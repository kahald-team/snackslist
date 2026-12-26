# Snack Time

Ứng dụng nội bộ cho team gom danh sách mua LOTTE Mart theo tháng, quản lý ngân sách và theo dõi việc mua, nhận hàng. Repository và các tài nguyên Docker dùng tên `snackslist`.

## Chạy ứng dụng

### Docker

Yêu cầu Docker và Docker Compose.

```sh
docker compose up -d --build
```

Mở [http://localhost:9999](http://localhost:9999). Các máy trong cùng mạng truy cập qua IP của máy chạy ứng dụng, cổng `9999`.

```sh
docker compose down
```

Project, service và container mang tên `snackslist`; image là `snackslist:local`. Thư mục `./data` được gắn vào `/app/data` trong container.

### Node.js

Dùng Node.js 22.13+ thuộc nhánh 22 hoặc Node.js 24+.

```sh
npm ci
npm start
```

Mở [http://localhost:5173](http://localhost:5173). Có thể đặt biến môi trường `HOST` và `PORT` trước khi chạy; mặc định là `0.0.0.0` và `5173`.

## Sử dụng

Mở trực tiếp từng trang theo tháng. Ví dụ với tháng 12/2026:

| Trang    | Đường dẫn           | Chức năng                                                              |
| -------- | ------------------- | ---------------------------------------------------------------------- |
| Cài đặt  | `/settings/2026/12` | Nhập thành viên, đặt ngân sách chung hoặc riêng và chốt danh sách.     |
| Giỏ hàng | `/shopping/2026/12` | Chọn thành viên, dán link sản phẩm, chỉnh số lượng và lưu giỏ.         |
| Mua hàng | `/summary/2026/12`  | Gom sản phẩm theo khu vực, đồng bộ giá, đánh dấu đã mua và xuất Excel. |

1. Cấu hình thành viên và ngân sách của tháng ở trang **Cài đặt**. Ngân sách mặc định là **200.000 đ/người**.
2. Thành viên thêm sản phẩm ở trang **Giỏ hàng**, hoặc sao chép giỏ tháng trước. Bấm **Lưu** để xác nhận các thay đổi.
3. Chốt danh sách ở trang **Cài đặt** khi đã gom đủ nhu cầu.
4. Người đi mua dùng trang **Mua hàng**; thành viên đánh dấu **Đã lấy** ở giỏ cá nhân khi nhận hàng.

Giỏ đã lưu và trạng thái mua, nhận được cập nhật giữa các trình duyệt qua SSE. Khi danh sách đã chốt, ứng dụng dừng thêm, sửa và xóa sản phẩm.

## Dữ liệu và phạm vi sử dụng

- Dữ liệu được lưu trong `data/list.json`. Sao lưu bằng cách chép file này; ứng dụng báo lỗi nếu file bị hỏng thay vì ghi đè.
- Ứng dụng không có đăng nhập hoặc phân quyền. Ai truy cập được đều có thể sửa giỏ và cài đặt; phù hợp với mạng nội bộ tin cậy.
- Chỉ hỗ trợ link `lottemart.vn` có đường dẫn `/product/`. Việc lấy thông tin và đồng bộ giá cần máy chủ truy cập được LOTTE Mart.
- Đồng bộ giá chỉ xóa sản phẩm khi LOTTE xác nhận hết hàng hoặc ngừng bán. Nếu không đọc được giá, sản phẩm được giữ lại và ứng dụng báo lỗi.

## Phát triển

Frontend dùng React, Tailwind CSS và các component shadcn/ui trên Radix; Vite tạo bản build trong `dist/`. Backend dùng HTTP server của Node.js và lưu dữ liệu JSON.

| Thư mục           | Nội dung                                                       |
| ----------------- | -------------------------------------------------------------- |
| `src/pages/`      | Ba trang giỏ hàng, mua hàng và cài đặt.                        |
| `src/components/` | Component giao diện; các primitive dùng chung nằm trong `ui/`. |
| `src/hooks/`      | Logic giỏ nháp, lưu giỏ và đồng bộ trạng thái.                 |
| `src/lib/`        | API client, xử lý tháng và dữ liệu sản phẩm.                   |
| `server/`         | HTTP/API, nghiệp vụ theo tháng, đọc sản phẩm và xuất Excel.    |
| `test/`           | Kiểm thử nghiệp vụ và API.                                     |

`npm start` tự build frontend trước khi chạy server. `npm run dev` chạy cùng luồng này, chưa có HMR. Khi sửa frontend, chạy `npm run build` rồi tải lại trang; khi sửa backend, khởi động lại process Node.

### Kiểm tra mã nguồn

```sh
npm run check
```

| Lệnh                   | Chức năng                                                      |
| ---------------------- | -------------------------------------------------------------- |
| `npm run lint`         | Kiểm tra JavaScript, React Hooks và thứ tự import bằng ESLint. |
| `npm run format`       | Định dạng mã nguồn bằng Prettier.                              |
| `npm run format:check` | Kiểm tra định dạng.                                            |
| `npm run check:unused` | Tìm file, export và dependency không dùng bằng Knip.           |
| `npm test`             | Chạy Vitest.                                                   |
| `npm run build`        | Build frontend.                                                |
| `npm run check`        | Chạy lint, kiểm tra định dạng, unused, test và build.          |

### Quy ước

- Dùng ES modules; component viết PascalCase, hook bắt đầu bằng `use`, biến và hàm viết camelCase.
- ESLint sắp xếp import; Prettier thống nhất dấu nháy đơn, dấu chấm phẩy, thụt lề 2 khoảng trắng và xuống dòng LF.
- Comment viết bằng tiếng Anh để giải thích lý do hoặc ràng buộc; nội dung giao diện viết bằng tiếng Việt.
- Màu giao diện lấy từ token trong `src/styles.css`. Dùng `Button` và lớp `control` để căn giữa chữ, icon trong nút và trigger; không bù vị trí theo từng nhãn. Giữ vùng bấm 44px cho nút thao tác trên mobile.
