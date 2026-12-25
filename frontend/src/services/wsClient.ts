export interface ServerMessage<T = unknown> {
  type: string;
  reqId?: string;
  payload: T;
}

type MessageHandler = (msg: ServerMessage) => void;
type ConnectionHandler = (connected: boolean) => void;

class BattleshipsWSClient {
  private ws: WebSocket | null = null;
  private msgHandlers = new Set<MessageHandler>();
  private connHandlers = new Set<ConnectionHandler>();
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private manualClose = false;
  private reqSeq = 0;
  private pendingQueue: string[] = [];

  private resolveWSUrl(): string {
    const envUrl = import.meta.env.VITE_WS_URL as string | undefined;
    if (envUrl && envUrl.trim().length > 0) {
      return envUrl.trim();
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.manualClose = false;
    const url = this.resolveWSUrl();
    const socket = new WebSocket(url);
    this.ws = socket;

    socket.onopen = () => {
      this.reconnectAttempt = 0;
      this.notifyConn(true);
      while (this.pendingQueue.length > 0 && socket.readyState === WebSocket.OPEN) {
        const raw = this.pendingQueue.shift();
        if (raw) socket.send(raw);
      }
    };

    socket.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as ServerMessage;
        this.msgHandlers.forEach((fn) => fn(parsed));
      } catch {
        // ignore malformed packets
      }
    };

    socket.onclose = () => {
      if (this.ws === socket) {
        this.ws = null;
      }
      this.notifyConn(false);
      if (!this.manualClose) {
        this.scheduleReconnect();
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect backoff
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(4000, 400 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  disconnect(): void {
    this.manualClose = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  send(type: string, payload: unknown = {}): string {
    this.reqSeq += 1;
    const reqId = `req_${Date.now()}_${this.reqSeq}`;
    const raw = JSON.stringify({ type, reqId, payload });

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    } else {
      if (this.pendingQueue.length < 16) {
        this.pendingQueue.push(raw);
      }
      this.connect();
    }
    return reqId;
  }

  onMessage(fn: MessageHandler): () => void {
    this.msgHandlers.add(fn);
    return () => this.msgHandlers.delete(fn);
  }

  onConnectionChange(fn: ConnectionHandler): () => void {
    this.connHandlers.add(fn);
    return () => this.connHandlers.delete(fn);
  }

  private notifyConn(connected: boolean): void {
    this.connHandlers.forEach((fn) => fn(connected));
  }
}

export const wsClient = new BattleshipsWSClient();
