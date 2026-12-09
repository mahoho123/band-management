# Staging load test

`load-test.ts` 會以並行虛擬裝置測試 Band API 及 Socket.IO。它會為每個 session 建立獨立 cookie jar，模擬會員清單讀取、會員登入、成員／活動／假期／未讀通知查詢，以及 Socket.IO 連線。

## 執行前設定

只可使用獨立 staging URL。不要把正式網址或含有真實會員資料的 production credential 放入測試。

```bash
export LOAD_TEST_BASE_URL="https://staging.example.com"
export LOAD_TEST_BAND_ID="2"
export LOAD_TEST_MEMBER_CREDENTIALS='{"101":"staging-password-1","102":"staging-password-2"}'
```

`LOAD_TEST_MEMBER_CREDENTIALS` 可以使用多個 staging 測試會員。裝置會以 round-robin 方式使用這些帳號。若 staging 啟用了登入 rate limit，應準備足夠的測試會員，否則結果會反映 rate limit 而不是系統承載力。

## 50／100 裝置測試

```bash
pnpm load-test --devices=50
pnpm load-test --devices=100
```

測試會在 `load-test-results/` 輸出 JSON 原始數據及 Markdown 摘要。摘要包含每個操作的 p50、p95、錯誤數、device success rate、錯誤率及 session throughput。測試結束會主動斷開 Socket.IO 連線。

## 出席寫入測試

預設是 read-only，不會改動資料。只有在 staging 專用 Band 及測試活動上，並明確設定以下環境變數才會寫入 `unknown` 出席狀態：

```bash
export LOAD_TEST_ALLOW_WRITES=true
export LOAD_TEST_EVENT_ID="9001"
export LOAD_TEST_MEMBER_ID="101"
pnpm load-test --devices=50
```

寫入模式只適合 staging 測試資料。不要在正式 Band 執行。測試後按 staging 的資料清理流程還原測試活動及出席資料。

## 可選設定

```bash
export LOAD_TEST_TIMEOUT_MS="15000"
export LOAD_TEST_OUTPUT_DIR="load-test-results"
```

腳本量度的是 API／Socket.IO server timing。瀏覽器畫面由點擊至 UI 更新的反應時間，需要另行使用真實瀏覽器 crawl，不能從 API latency 推算。
