# API dự kiến cần triển khai theo màn hình

## Lát 1 — Tra cứu ấn bản (INT-BOOK-001–002) - Thái 

| Route màn hình                                      | API route backend                        | Mục tiêu API route                                                                                                                                                                              |
| ----------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/catalog/titles/:titleId`, `/stock-receipts`, `/pos` — thu mua | `GET /api/editions/isbn-lookup/{isbn}` | Tra cứu metadata từ Google Books hoặc Open Library; trả ứng viên để xác nhận, cho phép nhập thủ công. Tái sử dụng tra cứu nội bộ hiện có và xử lý nhiều ấn bản cùng ISBN. |

## Lát 2 — Ca két và thanh toán (CASH-001–005, PAY-001–007) - Thái

| Route màn hình                    | API route backend                                  | Mục tiêu API route                                                                            |
| ----------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `/pos/shift`                      | `GET /api/cash-sessions/current`                 | Lấy ca két hiện hành.                                                                       |
| `/pos/shift`                      | `POST /api/cash-sessions`                        | Mở ca với số tiền đầu ca.                                                                 |
| `/pos/shift`                      | `GET /api/cash-sessions/{id}`                    | Xem trạng thái và số dư ca két.                                                           |
| `/pos/shift`                      | `GET /api/cash-sessions/{id}/entries`            | Xem sổ thu chi của ca.                                                                        |
| `/pos/shift`                      | `POST /api/cash-sessions/{id}/close`             | Đóng ca, ghi số kiểm đếm và giải trình chênh lệch.                                   |
| `/pos/shift`, `/approvals`      | `POST /api/cash-sessions/{id}/adjustments`       | Đề nghị điều chỉnh két có audit.                                                        |
| `/pos/shift`, `/approvals`      | `POST /api/cash-sessions/{id}/variance-approval` | Admin xử lý chênh lệch két.                                                                |
| `/pos` | `POST /api/payments` | Tạo yêu cầu thanh toán gắn chứng từ; việc ghi nhận thành công phải phối hợp nguyên tử với giao dịch nguồn, không cho client tự xác nhận. |
| `/pos`, `/pos/customer-display` | `GET /api/payments/{id}` | Lấy trạng thái thực từ backend; truyền ID giao dịch giữa các màn hình theo cách được cấp quyền. |
| `/pos`, `/pos/customer-display` | `POST /api/payments/{id}/vietqr`                 | Tạo yêu cầu thanh toán VietQR. **Chặn: OQ-006.**                                     |
| `/pos`                            | `POST /api/payment-webhooks/{provider}`          | Xác thực thông báo ngân hàng, đối soát và chống ghi trùng. **Chặn: OQ-006.** |

## Lát 3 — Bán tại quầy (SALE-001–008) - Phong

| Route màn hình                            | API route backend                          | Mục tiêu API route                                                            |
| ------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------- |
| `/pos` — bán                            | `POST /api/sales`                        | Tạo hóa đơn nháp cho khách vãng lai hoặc thành viên.                  |
| `/pos` — bán | `PATCH /api/sales/{id}` | Thay đổi khách của hóa đơn nháp và tính lại giá theo hạng. |
| `/pos` — bán, `/pos/customer-display` | `GET /api/sales/{id}` | Xem chi tiết và trạng thái hóa đơn; cung cấp chứng từ gốc cho luồng duyệt đảo hiện có. |
| `/pos` — bán                            | `POST /api/sales/{id}/lines`             | Quét CopyBarcode, kiểm tra điều kiện bán và khóa bản sách.            |
| `/pos` — bán                            | `DELETE /api/sales/{id}/lines/{lineId}`  | Bỏ dòng hóa đơn và giải phóng bản sách.                               |
| `/pos` — bán                            | `POST /api/sales/{id}/cancel`            | Hủy hóa đơn chưa thanh toán và giải phóng khóa.                       |
| `/pos` — bán                            | `POST /api/sales/{id}/quote`             | Tính giá và mức giảm theo hạng thành viên.                              |
| `/pos` — bán                            | `POST /api/sales/{id}/complete`          | Hoàn tất sau thanh toán thành công, ghi nhận bán và chi tiêu hợp lệ. |

## Lát 4 — Thuê, gia hạn và trả (RENT-001–005, EXT-001–002, RETURN-001–006) - Khánh

| Route màn hình     | API route backend                           | Mục tiêu API route                                                                                     |
| -------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `/pos` — thuê    | `POST /api/rentals`                       | Lập phiếu thuê nháp và kiểm tra điều kiện khách; phần phụ thuộc phí chờ OQ-003.                      |
| `/pos` — thuê, gia hạn, trả | `GET /api/rentals/{id}` | Xem phiếu, lịch sử gia hạn và phí dự kiến theo số ngày yêu cầu; phần tính phí chờ OQ-003. |
| `/pos` — thuê    | `POST /api/rentals/{id}/lines`            | Quét CopyBarcode, kiểm tra và khóa bản sách; hợp đồng chi tiết chờ spec được duyệt.                              |
| `/pos` — thuê    | `DELETE /api/rentals/{id}/lines/{lineId}` | Bỏ bản khỏi phiếu nháp và giải phóng khóa.                                   |
| `/pos` — thuê | `POST /api/rentals/{id}/cancel` | Hủy phiếu thuê nháp và giải phóng các bản đã khóa; xác định chi tiết trong spec. |
| `/pos` — thuê    | `POST /api/rentals/{id}/complete`         | Xác nhận đủ cọc bằng 100% giá bán thực tế trước khi giao sách. **Chặn: OQ-003.**     |
| `/pos` — gia hạn | `GET /api/rentals`                        | Tìm phiếu thuê theo mã phiếu, CopyBarcode hoặc thông tin khách.                                     |
| `/pos` — gia hạn | `POST /api/rentals/{id}/extensions` | Gia hạn tại quầy khi còn hạn, tối đa hai lần và bảy ngày mỗi lần; phần tính phí chờ OQ-003. |
| `/pos` — trả     | `POST /api/rentals/{id}/return-quotes`    | Kiểm tra đủ bản và tính nghĩa vụ, cọc sau kiểm định. **Chặn: OQ-003, OQ-004.**        |
| `/pos` — trả     | `POST /api/rentals/{id}/returns`          | Quyết toán toàn bộ phiếu, cập nhật bản sách và đóng phiếu. **Chặn: OQ-003, OQ-004.** |

## Lát 5 — Kiểm kê (INV-004–005) - Minh 

| Route màn hình     | API route backend                            | Mục tiêu API route                                              |
| -------------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| `/inventory-check` | `POST /api/inventory-checks`               | Mở đợt kiểm kê theo phạm vi và khóa các bản liên quan. |
| `/inventory-check` | `GET /api/inventory-checks/{id}`           | Xem phạm vi và tiến độ kiểm kê.                            |
| `/inventory-check` | `POST /api/inventory-checks/{id}/scans`    | Ghi nhận bản sách được quét bằng CopyBarcode.             |
| `/inventory-check` | `POST /api/inventory-checks/{id}/complete` | Đối chiếu và tạo đề nghị chênh lệch; không tự áp dụng điều chỉnh, giữ khóa đến khi xử lý theo quy trình duyệt. |
| `/inventory-check` | `POST /api/inventory-checks/{id}/cancel`   | Hủy đợt và giải phóng khóa bản sách.                     |

## Lát 6 — Bản ghi ca và chấm công (SHIFT-001, ATT-001–002) - An 

| Route màn hình                   | API route backend                      | Mục tiêu API route                                                            |
| ---------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------- |
| `/hr/shifts`, `/hr/attendance` | `GET /api/hr/shifts`                 | Tra cứu bản ghi ca thực tế theo quyền.                                     |
| `/hr/shifts`, `/hr/attendance` | `POST /api/hr/shifts`                | Tạo bản ghi ca làm việc thực tế.                                          |
| `/hr/attendance`                 | `POST /api/hr/shifts/{id}/check-in`  | Ghi thời điểm vào ca theo giờ hệ thống; cơ chế xác thực chờ OQ-010. |
| `/hr/attendance`                 | `POST /api/hr/shifts/{id}/check-out` | Ghi thời điểm ra ca theo giờ hệ thống; cơ chế xác thực chờ OQ-010.   |
| `/hr/attendance`                 | `GET /api/hr/attendance`             | Tổng hợp bảng chấm công theo quyền và kỳ.                               |
