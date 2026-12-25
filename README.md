# Battleships 1v1 — Real-Time Web Game

Web game bắn tàu đối kháng **1v1 thời gian thực** trên trình duyệt (React + TypeScript + Tailwind CSS + Zustand ở Frontend, Go + Gorilla WebSocket Authoritative Server ở Backend).

## Tính năng chính
- **Chơi 1v1 qua phòng (Room-based)**: Tạo phòng nhận mã 6 ký tự và link mời trực tiếp (`/room/:code`), giới hạn tối đa 2 người/phòng.
- **2 Giai đoạn cốt lõi**:
  1. **Xếp thuyền (`PLACING`)**: Xếp 5 tàu (`Carrier 5`, `Battleship 4`, `Cruiser 3`, `Submarine 3`, `Destroyer 2`) lên bàn cờ `10x10` bằng kéo-thả hoặc click chọn ô, xoay ngang/dọc (`R`), xếp ngẫu nhiên (`Random`), và xác nhận `Ready`.
  2. **Bắn thuyền (`PLAYING`)**: Khai hỏa thời gian thực với hồi chiêu độc lập (`1.5s`/phát do server kiểm soát). Tọa độ tàu chưa chìm của đối thủ tuyệt đối không bao giờ gửi xuống client cho đến khi trận kết thúc (`FINISHED`).
- **Tự động kết nối lại (`Reconnect`)**: Giữ trận trong 60 giây nếu người chơi tải lại trang (F5) hoặc mất mạng tạm thời, tự động khôi phục bàn cờ bằng `playerToken`.
- **Chơi lại (`Rematch`)**: Cả 2 bấm Rematch sau trận để reset bàn cờ và đấu ván mới ngay trong phòng.

## Chạy bằng Docker Compose (Chuẩn Web Deployment)

```bash
docker compose up --build
```
Mở trình duyệt tại `http://localhost:8080`.

## Chạy môi trường Development

### 1. Backend (Go 1.24+)
```bash
cd backend
go test -v ./...
go run ./cmd/server
```
Server lắng nghe tại `:8080` (`/ws` và `/api/health`).

### 2. Frontend (Node.js 20+)
```bash
cd frontend
npm install
npm run dev
```
Mở trình duyệt tại `http://localhost:5173` (Vite tự động proxy `/ws` và `/api` sang `:8080`).
