# k6 Load Test — Battleships 1v1 (5.000 phòng / 10.000 người chơi)

Script [battleships-loadtest.js](./battleships-loadtest.js) dùng `k6/websockets`:
- **1 VU = 1 Phòng = 2 kết nối WebSocket thật (Player A & Player B)**.
- Mỗi cặp tự thực hiện đúng luồng thật: `CREATE_ROOM` → `JOIN_ROOM` → `RANDOMIZE_SHIPS` → `SET_READY` → chờ hết `2.6s` tung đồng xu → bắn theo lượt (`HIT/SUNK` bắn tiếp, `MISS` đổi lượt) cho đến khi `GAME_OVER` hoặc hết `MAX_MATCH_MS`.

## 1. Khởi chạy Backend trước
```powershell
cd c:\Users\ADMIN\project\game\backend
go build -o server.exe ./cmd/server
.\server.exe -port 8080
```

## 2. Chạy tăng dần theo cấp độ

### Bước 1: Smoke Test (10 phòng = 20 người chơi)
```powershell
k6 run -e ROOMS=10 -e RAMP_UP=5s -e HOLD=15s -e RAMP_DOWN=5s k6/battleships-loadtest.js
```

### Bước 2: Medium Test (500 phòng = 1.000 người chơi)
```powershell
k6 run -e ROOMS=500 -e RAMP_UP=20s -e HOLD=30s -e RAMP_DOWN=10s k6/battleships-loadtest.js
```

### Bước 3: Full Target (5.000 phòng = 10.000 người chơi)
```powershell
k6 run k6/battleships-loadtest.js
```
*(Có thể đổi địa chỉ server remote bằng `-e WS_URL=wss://your-domain.com/ws`)*

## 3. Biến môi trường tùy chỉnh
| Biến | Mặc định | Ý nghĩa |
| :--- | :--- | :--- |
| `WS_URL` | `ws://localhost:8080/ws` | Địa chỉ WebSocket server |
| `ROOMS` | `5000` | Số phòng đồng thời (`× 2` = số người chơi) |
| `RAMP_UP` | `90s` | Thời gian tăng dần tới `ROOMS` |
| `HOLD` | `60s` | Thời gian giữ tải tối đa |
| `RAMP_DOWN` | `30s` | Thời gian hạ tải |
| `SHOT_THINK_MS` | `900` | Độ trễ giữa mỗi phát bắn của bot (ms) |
| `MAX_MATCH_MS` | `90000` | Thời gian tối đa giữ 1 cặp trước khi đóng & mở lại (ms) |
| `PLAY_FULL_MATCH` | `true` | `false` nếu chỉ muốn test khả năng giữ 10k socket mở mà không bắn |

## 4. Lưu ý quan trọng khi chạy 10.000 kết nối trên 1 máy

### Trên Windows
Mỗi kết nối TCP chiếm 1 **ephemeral port**. Mặc định Windows chỉ cấp ~16.384 port (`49152–65535`). Mở **PowerShell (Admin)** kiểm tra / nới rộng trước khi test 5.000 phòng:
```powershell
netsh int ipv4 show dynamicport tcp
netsh int ipv4 set dynamicport tcp start=10000 num=55000
```

### Trên Linux / Docker
Tăng giới hạn file descriptor trước khi chạy server & k6:
```bash
ulimit -n 65535
```


k6 run -e WS_URL=ws://127.0.0.1:18080/ws -e ROOMS=500 -e RAMP_UP=3s -e HOLD=15s
 -e RAMP_DOWN=3s battleships-loadtest.js