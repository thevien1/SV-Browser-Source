# SV Browser 1.0.89

- Nhận window_geometry=screen trên API start thường/ẩn danh để phối hợp Editor 3.1.146.
- Tự tính UI scale vừa ô Chromium, có xét DPI; đặt và đo khung native thay vì trộn tọa độ CDP với kích thước màn hình thật.
- Windows Win32/DWM; macOS CoreGraphics + hiệu chỉnh CDP; không dùng screen fingerprint của profile để chia desktop.
- Chỉ áp dụng một lần lúc mở profile; không ép lại cửa sổ người dùng đang tự kéo. Headless và client API cũ giữ nguyên.
- Thử thực tế 10 Chrome trống trên Windows: 5 trên/5 dưới không chồng. CI chạy cùng kiểm tra trên Apple Silicon.
- Hướng dẫn/API: API-WINDOW-GEOMETRY.md. Nên đóng profile cũ và chạy lại để Scale mới có hiệu lực.

- Sửa bridge CFArray/CFDictionary khi đọc CoreGraphics trên macOS.
