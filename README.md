# Snackslist

Trang nội bộ để team dán link sản phẩm LOTTE Mart, gom danh sách mua theo từng tháng và theo dõi việc lấy hàng.

## Chạy bằng Docker

```powershell
docker compose up -d --build
```

Mở `http://localhost:9999`. Người khác trong cùng mạng dùng địa chỉ IP của máy này với cổng `9999`.

Dừng trang:

```powershell
docker compose down
```

## Chạy bằng Node

Yêu cầu Node.js 22.12 trở lên.

```powershell
npm ci
```

```powershell
npm start
```

Trang chạy ở `http://localhost:5173`. Muốn đổi cổng thì đặt biến `PORT` trước khi chạy.

## Các trang

Ba trang không có nút chuyển qua lại, hãy mở bằng địa chỉ. Ví dụ với tháng 12/2026:

- `/shopping/2026/12`: chọn tên, dán link và quản lý giỏ cá nhân.
- `/summary/2026/12`: danh sách gom theo khu vực cho người đi mua, xuất Excel, đồng bộ giá.
- `/settings/2026/12`: thành viên, ngân sách và chốt danh sách.

## Dữ liệu

Mọi thứ nằm trong `data/list.json`. Sao lưu bằng cách chép file này. Nếu file bị hỏng, trang dừng lại và báo lỗi thay vì ghi đè.

## Cần biết

- Trang không có đăng nhập. Ai mở được trang đều sửa được giỏ hàng và cài đặt.
- Ngân sách mặc định là 200.000 đ mỗi người.
- Chỉ nhận link `lottemart.vn` có đường dẫn `/product/`.
- Đồng bộ giá chỉ xóa món khi LOTTE báo hết hàng hoặc ngừng bán. Không đọc được giá thì món vẫn được giữ và trang báo lỗi.
- LOTTE chặn máy chủ Cloudflare đọc trang sản phẩm (thử ngày 26/12/2026), nên trang này không chạy được trên Cloudflare Workers.
- Phông Be Vietnam Pro dùng giấy phép OFL, xem `src/assets/fonts/OFL.txt`.

## Kiểm tra

```powershell
npm test
```
