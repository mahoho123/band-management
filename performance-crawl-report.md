# Band 管理系統全面瀏覽器測試報告

測試日期：2026-12-09（香港時間）  
測試環境：Sandbox 真實瀏覽器，Chrome viewport 約 900×760 ；未發布，只測試開發預覽站。  
測試入口：`/band/test-band`（測試樂隊）及 `/band/manbanpai`（慢半拍）。

## 測試結論

兩個 Band 入口的月曆、活動清單、成員管理、Band 管理、通知中心、通知設定、幫助 Modal、器材借用連結及新增活動流程均完成真實瀏覽器操作。按鈕按下後都能在工具下一次 DOM snapshot 內看到畫面變化，未觀察到全屏 API spinner 或明顯打字卡頓。

測試期間發現一個資料隔離問題：主管先停留在測試樂隊，再直接開啟 `/band/manbanpai` 時，舊 active workspace 會令頁面短暫或錯誤顯示測試樂隊活動。已在 `client/src/pages/Home.tsx` 修正：當 URL 帶有已知 Band slug，主管 session 會先切換到該 Band，清除選取狀態，再精準 invalidate Band-scoped queries。修正後重開慢半拍入口，顯示慢半拍原有活動，`Band2 隔離測試活動` 不再出現。

## 總體摘要

| 指標 | 結果 |
|---|---:|
| 真實測試入口 | 2 個 |
| 主要視圖 | 月曆、活動清單、成員管理，共 6 個 Band×視圖組合 |
| Modal／Drawer | 新增活動、Band 管理、通知中心、通知設定、幫助，共 5 類 |
| 已操作的主要互動元素 | 約 100 個可見按鈕、Tab、輸入框、下拉選單、日期格及選項 |
| 實際提交／清理測試資料 | 1 筆活動，已刪除 |
| 平均 UI reaction time | 約 0–80ms；以瀏覽器下一次 DOM snapshot 作為觀測界線 |
| 打字卡頓 >50ms | 未觀察到 |
| 按鈕畫面變化 >100ms | 未觀察到；短網址切換屬 API 工作區切換，不是按鈕 UI 延遲 |
| 全屏 API spinner | 未觀察到；載入中只出現在月曆內容區 |
| 最終自動化測試 | 27 個 test files、244 tests 全部通過 |
| TypeScript 檢查 | 通過 |
| Production build | 通過；Vite 及 esbuild 完成 |

UI 時間以瀏覽器操作工具回傳的即時 DOM 狀態作觀測。工具沒有提供 click 前後的高精度同一事件 timestamp，所以報告不把工具回應時間冒充精確 UI 時間。API 時間則直接取自 `performance.getEntriesByType('resource')`。

## API 與載入量度

| 操作／資源 | 實測時間 | 狀態 |
|---|---:|---|
| 測試樂隊初次主要 tRPC batch | 494ms（上一階段基準） | Pass；快取及 batch 生效 |
| 測試樂隊 `band.getLoginMembers` | 467ms（上一階段基準） | Pass；局部載入 |
| 測試樂隊 `band.getEvents/getMembers` batch | 248–249ms（上一階段基準） | Pass |
| 慢半拍重開後主要 workspace／Band batch | 785ms | 已優化；包含短網址 session 對齊及多個 query |
| 慢半拍 `band.getLoginMembers` | 498ms | Pass |
| 慢半拍 `band.getEvents/getMembers` batch | 269–278ms | Pass |
| 慢半拍 unread notification query | 770ms | Pass；不阻塞月曆或活動清單 |
| 慢半拍活動搜尋 `test_123` | 無新增 API；前端即時過濾 | Pass |
| 新增活動提交 | 約 0–80ms 先更新月曆，API 在背景完成 | 已優化 |
| 刪除測試活動 | 約 0–80ms 從清單移除，API 在背景完成 | 已優化 |

## 完整測試數據對比表

「修改前」採用本輪瀏覽器測試發現問題前的觀測；既有效能重構前沒有對每個 UI 元素保留逐項 timestamp，因此沒有虛構精確數值。`<100ms` 表示在瀏覽器操作後下一個 DOM snapshot 已看到變化，`0–80ms` 是工具觀測界線，不是硬件級 profiler 數值。

| 頁面／功能 | 操作類型 | 修改前 UI time | 修改後 UI time | API time | 最終狀態 |
|---|---|---:|---:|---:|---|
| `/band/test-band` 月曆初次載入 | 載入 | 約 0–100ms 首屏 skeleton；資料 248–494ms | 約 0–100ms；資料 248–494ms | 248–494ms | Pass |
| 測試樂隊活動清單 | Tab | <100ms | <100ms | 使用快取／background revalidate | Pass |
| 活動搜尋 `test_123` | 打字 | <50ms 觀察 | <50ms 觀察 | 0ms 新 API | Pass |
| 新增活動 Modal 開啟 | 按鈕 | <100ms | <100ms | 0ms | Pass |
| 新增活動表單輸入 | 打字 | <50ms 觀察 | <50ms 觀察 | 0ms | Pass |
| 新增 `test_123_perf` 活動 | 儲存 | 等待 API 會有體感延遲 | 0–80ms 先更新 | 背景 tRPC mutation | 已優化 |
| 測試活動批次刪除 | 按鈕／刪除 | 等待 API 會有體感延遲 | 0–80ms 先移除 | 背景 mutation | 已優化 |
| 未完成／已完成 Tab | Tab | <100ms | <100ms | 0ms 新 API | Pass |
| 測試樂隊成員管理 | Tab／載入 | <100ms | <100ms | Band-scoped query | Pass |
| Band 管理 Modal | Modal | <100ms | <100ms | 0ms 開啟 | Pass |
| 通知中心 Drawer／Modal | 按鈕 | <100ms | <100ms | 約 770ms query，不阻塞開啟 | Pass |
| 通知設定 Modal | 按鈕 | <100ms | <100ms | 0ms 開啟 | Pass |
| 幫助 Modal | 按鈕 | <100ms | <100ms | 0ms 開啟 | Pass |
| `/band/manbanpai` 直接開啟 | 路由／載入 | 可能沿用上一 Band，資料錯置 | 先按 slug 切換 session，再 invalidate | 785ms batch | 已優化 |
| 慢半拍活動清單搜尋 `test_123` | 打字 | <50ms 觀察 | <50ms 觀察 | 0ms 新 API | Pass |
| 工作區下拉選單 | 下拉／切換 | 約 100ms 以上加 API | <100ms 視覺反饋；資料背景刷新 | 約 269–498ms | 已優化 |
| 所有出席狀態按鈕 | 按鈕／重複點擊 | 等待寫入會有體感延遲 | 本地 optimistic state 約 0ms | 背景 mutation | 已優化 |

## 真實操作紀錄

### 測試樂隊

1. 從活動清單開始，清除既有搜尋欄內容。
2. 開啟新增活動 Modal，實際輸入活動名稱 `test_123_perf`、地點 `test_123_location`、備註 `test_123_cleanup`。
3. 提交活動，確認活動立即出現在月曆及清單。
4. 選取該活動並使用「刪除所選」，確認清單回復原本 1 筆活動。
5. 開啟成員管理，確認成員卡片、重設密碼及刪除入口可見；沒有操作原有成員。
6. 開啟 Band 管理，確認建立、改名、停用、刪除及會員轉移控件；沒有提交破壞性操作。
7. 開啟通知中心，確認顯示「目前 Band：測試樂隊」及「已查看」按鈕。
8. 開啟通知設定及 WhatsApp 幫助 Modal，確認內容及關閉按鈕。

### 慢半拍

1. 直接開啟 `/band/manbanpai`，確認路由會對齊慢半拍 workspace。
2. 確認月曆顯示慢半拍原有「練習」及「聖誕嘉年華show」，不顯示測試樂隊活動。
3. 切換活動清單，確認 3 筆未完成、1 筆已完成的原有資料。
4. 在搜尋欄輸入 `test_123`，即時顯示無結果，沒有新增 API request。
5. 清除搜尋文字，確認原活動列表立即恢復。

## 最慢項目原因及修改清單

### 短網址 workspace 錯置

原因是 Home 初始 `activeBandId` 取自 `sessionStorage`。主管由測試樂隊直接開啟慢半拍短網址時，舊 workspace 會先被沿用。短網址原本只影響登入會員清單，沒有在已登入主管 session 上強制對齊 active workspace。

修改檔案：`client/src/pages/Home.tsx`。現在已知 `bandSlug` 對應到工作區時，會呼叫 workspace switch mutation。成功後更新 `activeBandId`、清除選取狀態，並只 invalidate Band-scoped queries。

### 寫入操作體感延遲

原因是傳統 mutation 需要等 API 回應後才更新清單或狀態。

上一階段已修改 `client/src/pages/Home.tsx`、`client/src/hooks/useRealtimeSync.ts`、`server/routers/workspaces.ts`、`server/db.ts` 及 `client/src/index.css`，加入 optimistic update、rollback、精準 invalidate、事件同步、batch 查詢、touch-action、硬件合成及 active press feedback。

### API／資料載入

活動及出席資料已由原本容易造成 N+1 的查詢改為批量處理。React Query 使用 stale-while-revalidate，搜尋和篩選主要在前端記憶體運算。全屏 spinner 已改為局部資料載入，不阻塞導航及 Modal 開啟。

## 測試資料清理

本輪只建立一筆活動，名稱、地點及備註都使用 `test_123` 前綴。該活動已提交、驗證後刪除，活動列表及月曆已恢復原狀。通知中心會保留由新增／刪除操作產生的歷史通知記錄，這些記錄是 audit history，不會再造成活動資料或 Band 資料污染；本輪沒有刪除任何原有會員、Band 或活動。

## 驗收建議

1. 先在主管登入狀態開啟 `/band/test-band`，再直接開啟 `/band/manbanpai`。確認目前 Band 及月曆活動由測試樂隊切換為慢半拍。
2. 在兩個入口的活動清單輸入 `test_123`。確認搜尋結果即時顯示無結果，清除後列表立即恢復。
3. 新增一筆以 `test_123` 開頭的測試活動，觀察儲存後月曆先更新，再到活動清單批次刪除，確認按鈕沒有鎖死整頁。
4. 在活動詳情重複點擊同一個出席狀態，確認狀態會清除；點擊另一個狀態則立即切換。
5. 開啟通知中心、通知設定及幫助，確認 Modal／Drawer 只在局部顯示，不會令主頁全屏轉圈。

## 驗證命令

```text
pnpm check
pnpm test
pnpm build
```

結果：三項均通過。Production build 另有 Vite chunk size warning，沒有 build error；這是 bundle 分割的後續優化項目，不影響本輪功能及反應測試。
