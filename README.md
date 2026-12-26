# Lotte Team Cart

Trang web nội bộ để team paste link sản phẩm Lotte Mart, gom danh sách mua theo từng tháng và theo dõi trạng thái lấy hàng.

## Chạy bằng Docker

```powershell
docker compose up --build
```

App chạy tại:

```text
http://localhost:9999
```

Dữ liệu runtime được lưu ở `./data/list.json` thông qua volume `./data:/app/data`, nên rebuild container không làm mất dữ liệu.

Nếu vừa cập nhật Dockerfile, rebuild lại image:

```powershell
docker compose down
docker compose up -d --build
```

Chạy nền:

```powershell
docker compose up -d --build
```

Dừng app:

```powershell
docker compose down
```

## Chạy local bằng Node

Yêu cầu Node.js 20.19+ (nhánh 20) hoặc 22.12+.

```powershell
npm ci
npm start
```

`npm start` build giao diện React và shadcn/ui bằng Vite trước khi chạy máy chủ. Có thể build riêng bằng `npm run build`.

Mặc định server chạy ở `http://localhost:5173` khi chạy trực tiếp bằng Node. Người khác trong cùng mạng có thể mở địa chỉ LAN mà server in ra trong terminal.

Nếu port `5173` đang bận:

```powershell
$env:PORT=5174
npm start
```

## Các trang chính

Ví dụ với tháng 05/2026:

- `http://localhost:9999/settings/2026/05`: cài đặt budget, danh sách thành viên và khóa shopping.
- `http://localhost:9999/shopping/2026/05`: thành viên chọn tên, paste link Lotte Mart và quản lý giỏ cá nhân.
- `http://localhost:9999/summary/2026/05`: người đi mua xem danh sách được gom theo sản phẩm và đánh dấu phần hàng của từng người.

## Dữ liệu

- Dữ liệu được lưu tại `data/list.json`, tách theo tháng dạng `YYYY-MM`.
- Budget mặc định là `200000` VND mỗi người.
- App chỉ nhận link thuộc domain `lottemart.vn` và có đường dẫn `/product/`.

## Kiểm tra

```powershell
node --test
```
