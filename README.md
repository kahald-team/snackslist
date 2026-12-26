# Snackslist

Trang nội bộ để team dán link sản phẩm LOTTE Mart, gom danh sách mua theo từng tháng và theo dõi việc lấy hàng.

Tên hiển thị là **Snack Time**; tên repository, package và tài nguyên Docker là `snackslist`.

## Chạy bằng Docker

```powershell
docker compose up -d --build
```

Mở `http://localhost:9999`. Người khác trong cùng mạng dùng địa chỉ IP của máy này với cổng `9999`.

Compose dùng project, service và container `snackslist`, image `snackslist:local`. Dữ liệu được gắn từ `./data` vào `/app/data`.

Nếu đã chạy bản cũ, dùng lệnh sau để thay container cũ bằng tên mới. Dữ liệu trong `./data` được giữ nguyên:

```powershell
docker compose up -d --build --remove-orphans
```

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
- Giao diện dùng các component shadcn/ui trên Radix, theme neutral và phông hệ thống.

## Cấu trúc và quy ước

- `src/pages/`: bố cục và luồng hiển thị của ba trang.
- `src/hooks/use-shopping-cart.js`: giỏ nháp, lưu giỏ, đồng bộ SSE và xử lý chốt danh sách.
- `src/components/ui/`: các component giao diện dùng chung; `src/components/shopping-cart.jsx` chứa phần hiển thị giỏ.
- `server/`: HTTP/API, nghiệp vụ theo tháng, đọc sản phẩm LOTTE và lưu dữ liệu.
- JavaScript dùng ES modules; component viết PascalCase, hook bắt đầu bằng `use`, biến/hàm viết camelCase.
- Import được ESLint sắp xếp; Prettier thống nhất dấu nháy đơn, dấu chấm phẩy, thụt lề 2 khoảng trắng và xuống dòng LF.
- Comment viết bằng tiếng Anh, giải thích lý do hoặc ràng buộc; nội dung giao diện viết bằng tiếng Việt.
- Màu giao diện lấy từ token trong `src/styles.css`. Dùng `Button` và lớp `control` cho các trigger để căn giữa chữ/icon; không bù vị trí theo từng nhãn. Nút chính giữ vùng bấm 44px trên mobile.
- `npm run dev` hiện chạy build rồi khởi động Node, chưa có HMR. Sau khi sửa frontend, chạy `npm run build` và tải lại trang; sau khi sửa backend, khởi động lại process Node.

## Kiểm tra

```powershell
npm run check
```

Lệnh này chạy ESLint, Prettier, Knip (file/export/dependency không dùng), Vitest và build production. Có thể chạy riêng `npm run lint`, `npm run format:check`, `npm run check:unused`, `npm test` hoặc `npm run build`. Dùng `npm run format` để định dạng mã nguồn.
