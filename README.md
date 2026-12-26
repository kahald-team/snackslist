# Snacks List

Trang nội bộ để team dán link sản phẩm LOTTE Mart, gom danh sách mua theo từng tháng và theo dõi việc lấy hàng. Trang chạy trên Cloudflare Workers, dữ liệu mỗi tháng nằm trong một Durable Object riêng.

## Chạy ở máy

Yêu cầu Node.js 22.12 trở lên.

```powershell
npm ci
npm run dev
```

Mở `http://127.0.0.1:8787`. Khi chạy ở máy, trang tự dùng tài khoản giả `local@example.com`. Dữ liệu thử nằm trong `.wrangler/`, tách hẳn khỏi bản trên mạng.

## Các trang

Ví dụ với tháng 12/2026:

- `/settings/2026/12`: thành viên, ngân sách và chốt danh sách.
- `/shopping/2026/12`: chọn tên, dán link và quản lý giỏ cá nhân.
- `/summary/2026/12`: danh sách gom theo khu vực cho người đi mua, xuất Excel, đồng bộ giá.

## Kiểm tra

```powershell
npm test
```

```powershell
npm run check
```

Lệnh thứ hai build giao diện và thử đóng gói, không đưa gì lên mạng.

## Đưa lên Cloudflare

```powershell
npx wrangler login
```

```powershell
npm run deploy
```

Lần đầu deploy, bật đăng nhập ngay sau đó:

1. Vào Cloudflare dashboard, mở **Workers & Pages**, chọn `snackslist`.
2. Mở tab **Access**, chọn **Protect this Worker behind Access**.
3. Chọn **All traffic**.
4. Ở **Authentication policy**, chỉ cho phép tên miền email hoặc các email của team.
5. Chọn **Apply Access**.
6. Mở trang trong cửa sổ ẩn danh. Phải thấy màn hình đăng nhập của Cloudflare.

Khi chưa bật Access, API trả lỗi 403 nên không ai đọc hay sửa được dữ liệu.

Access chỉ quyết định ai vào được trang. Người đã đăng nhập vẫn chọn được tên và sửa giỏ của người khác.

## Quay lại bản trước

```powershell
npx wrangler rollback
```

Lệnh này đổi lại mã nguồn, không hoàn tác dữ liệu giỏ hàng.

Bản Node/Docker cũ nằm trong commit đầu tiên của kho này. Để lấy ra một thư mục riêng:

```powershell
git worktree add ../snackslist-docker 283d1ad
```

## Cần biết

- Ngân sách mặc định là 200.000 đ mỗi người.
- Chỉ nhận link `lottemart.vn` có đường dẫn `/product/`.
- Đồng bộ giá chỉ xóa món khi LOTTE báo hết hàng hoặc ngừng bán. Không đọc được giá thì món vẫn được giữ và trang báo lỗi.
- Đồng bộ giá đọc 4 link mỗi lượt để nằm trong hạn mức gói miễn phí, nên giữ trang mở tới khi chạy xong.
- Phông Be Vietnam Pro dùng giấy phép OFL, xem `src/assets/fonts/OFL.txt`.
