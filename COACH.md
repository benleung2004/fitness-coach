# 健身教練：交俾 Claude Code 調整嘅指引

用戶喺手機用「設定 → 匯出俾 Claude」，將 `fitness-log-YYYY-MM-DD.json` 放入 `logs/`，然後叫 Claude「睇最新 log 幫我調整」。

## 攞最新資料
手機開咗同步之後，最新資料喺**私人** repo `benleung2004/fitness-data` 嘅 `data/fitness.json`（格式同匯出 JSON 一樣）。用呢個指令攞落 `logs/`，唔使用戶 AirDrop：

```bash
gh api repos/benleung2004/fitness-data/contents/data/fitness.json -H "Accept: application/vnd.github.raw" > logs/fitness-log-$(date +%F).json
```

如果失敗（例如未開同步），就叫用戶用手機「匯出俾 Claude」再放入 `logs/`。

**女朋友頁面**（`her/`，同一套程式，`window.FC_USER = 'her'`）：資料喺 `data/her.json`，食物相喺 `meals-her/<日期>/`。攞落 `logs/her-log-$(date +%F).json`。佢嘅計劃設定喺 `js/config.js` 最尾 `if (window.FC_USER === 'her')` 嗰段（減脂目標、佢嘅班次 A／SA／Day／P／N、帶氧 20 分鐘）。佢嘅身高、體重、體脂唔好寫入 code（公開 repo）。分析佢嘅 log 時，原則同下面「唔可以改嘅原則」唔同：佢目標係減脂，可以建議輕微熱量赤字。主帳戶用戶親口報告已發生嘅健康紀錄時，直接核對並合併到私人 `data/fitness.json`，保留其他欄位，以最新檔案 SHA 寫入並覆核。建議、問題同未完成活動唔計。夜班水量以開更日期記入 `days[日期].nightWater`，唔重複計入每日水量。伴侶資料由佢部手機寫入。

### 食物相
JSON 嘅 `meals`（`id`、`date`、`slot` 早／午／晚／小食、`note`、`up` 有冇上載、`path`；`text: true` = 冇相、只係文字紀錄，直接睇 `note`；`protein` = App 按文字關鍵字估有冇蛋白質，`null` = 冇字嘅相，要你睇相判斷再話俾用戶知）。相喺私人 repo 嘅 `meals/<日期>/<id>.jpg`。下載最近 7 日嘅相落 `logs/meals/`（**唔好上載、唔好 commit**）：

```bash
for d in $(seq 0 6 | xargs -I{} date -v-{}d +%F); do
  gh api "repos/benleung2004/fitness-data/contents/meals/$d" --jq '.[].path' 2>/dev/null | while read p; do
    mkdir -p "logs/$(dirname "$p")"; gh api "repos/benleung2004/fitness-data/contents/$p" -H "Accept: application/vnd.github.raw" > "logs/$p"; done
done
```

逐張睇相（Read 工具），每餐估：蛋白質（g）、大約熱量、有冇菜、甜飲。報告用表格：日期／餐／估計蛋白質／建議。目標每日蛋白質大約 1.6 g × 體重 kg。估算只係大概，要講明。

**睇完相一定要寫結果**（用戶要求）：寫去私人 repo 嘅 `data/claude-meals.json`（女朋友：`data/claude-meals-her.json`），**保留舊有 id，加新嘅**：
```json
{ "at": 1795520000000, "meals": { "<meal id>": { "desc": "炸雞飯、蜜糖芥末汁、雜菜、齋啡", "protein": 30, "kcal": 750, "veg": true, "at": 1795520000000 } } }
```
App 同步時會將結果顯示喺「飲食」頁（🤖 …），冇剔蛋白質嘅會自動剔（≥15g）。相上載咗已經喺手機刪走（私人 repo 嘅 `meals/` 有，唔好刪）。上載方法同下面 `claude-ack.json` 一樣（GET 攞 sha → PUT base64）。

## Claude 要做嘅嘢
1. 讀 `logs/` 入面**最新**嗰個 JSON（如果有舊 log，同上一個比較趨勢）。次序：
   - `noteForClaude`：用戶想改咩（可能係空，空都要主動分析）
   - `insights`：App 自動觀察（停滯、太辛苦、成日跳過、班次去唔到 gym、痛症、瞓覺等）
   - `activityMix`、`exerciseCompletion`：近 28 日做得多／做得少、每個動作完成率
   - `adjustments`、`adjustLog`：用戶喺手機已經套用咗嘅自動調整（例如移除咗某個動作）→ 如果應該變成永久改動，就改 `config.js`，並提醒用戶喺手機「設定 → 目前嘅自動調整」還原
   - `weeklySummaries`、`workouts`、`activities`、`days[*].checkin`、`days[*].rec`（當日建議咗咩）
   - `profile.noGym`（未有 gym 會籍：gym 日改做屋企徒手肌力，`home` 訓練當 gym 計）、`days[*].restDay`（用戶揀咗嗰日唔做運動，唔當做「冇去」）
   - `days[*].health`（Apple Watch 經 iPhone 捷徑匯入：`rhr` 靜止心率、`hrv`、`sleep` 小時、`kcal`、`ex` 運動分鐘、`km`）：睇睡眠／心率同班次、訓練量嘅關係；`days[*].steps`、`sleepH` 有手錶數據時係自動填
   - `roster`（每日班次）、`shiftTimesEffective`（上落班時間）、`gfRoster`（女朋友班次，可選）、`plan7`（App 按班表排嘅未來 7 日，`together` = 兩個都得閒嘅時段）：比較「排咗 gym」同實際 `workouts`，睇邊種班次經常做唔到
2. 用繁體中文（香港口語）寫一份簡短報告：
   - 過去 2–4 週嘅 gym 次數、帶氧分鐘、步數、睡眠、飲水同體重趨勢
   - 每個動作有冇進步，有冇停滯（連續 3 次同一重量、同一次數）
   - 痛症報告、精神差嘅日子同班次之間有冇關係
3. 提出 1–3 個**細**改動，等用戶批准之後先改 code。
4. 改完：
   - 將 `sw.js` 嘅 `CACHE_VERSION` 加 1，同埋 `js/config.js` 嘅 `version` 加 1
   - 測試：`node --check js/app.js`，再用 headless Chrome（`--allow-file-access-from-files`）開 `index.html` 喺 375px 闊度影相檢查（內置瀏覽器 pane 開本機檔案只係靜態快照，唔會行 JS）
   - 用戶批准先 commit / push 去 GitHub Pages

## 改邊度
- 目標、規則數字 → `js/config.js` 嘅 `targets`、`rules`
- 動作、組數、次數、替代動作 → `js/config.js` 嘅 `exercises`、`workouts`
- 班次提示、飲食建議、通勤建議 → `js/config.js`
- 用戶嘅 gym：chocoZAP 太和（有腿推機、「胸＋膊頭」二合一機（向前推 = chestPress、向中間夾 = chestFly）、腹背機（捲腹＋背伸展，樣同示範相唔同）、輔助引體上升機（`assistPullup`，kg = 輔助，越重越易，`progression()` 會建議減輔助）、鋼索滑輪機、可調凳、啞鈴；11/25 用戶確認其實有腿彎舉機、腿伸展機、多功能鋼索滑輪機；有自助洗衣機同乾衣機（洗＋乾各約 30 分鐘，用戶會趁等嘅時間做 gym）。冇下拉專用機、坐姿划船機、器械肩推，所以 row／latPulldown 用鋼索做，大腿後用 dbRdl（雙手各一隻；啞鈴重量一律係每隻手），肩推用 dbShoulderPress；冇嘅機喺 `exercises` 標 `noMachine: true`）。「點揀重量」教學 → `js/config.js` 嘅 `weightGuide`
- 動作教學（中文步驟、常見錯誤、示範圖）→ `js/library.js`；新動作要加相就由 free-exercise-db 下載、縮到 480px 闊放入 `img/ex/<key>-0.jpg`／`-1.jpg`，再加入 `sw.js` 預先快取清單
- 推薦邏輯 → `js/app.js` 嘅 `recommend()`
- gym 日熱身、帶氧收尾（燃脂）、屋企核心提示 → `js/config.js` 嘅 `gymExtras`；組數按時間／精神加減 → `setsFor()`；帶氧強度揀法 → `gymCardio()`。gym 只做器械，平板支撐／捲腹留返屋企
- 班表排程（邊日 gym、通勤、恢復）→ `js/app.js` 嘅 `planDays()`、`gymScore()`、`commuteFeasible()`；預設上落班時間 → `js/config.js` 嘅 `shiftDefaults`
- 女朋友一齊郁（佢嘅班次時間、得閒時段計法、活動建議）→ `js/config.js` 嘅 `gfShifts`、`together`；邏輯 → `togetherWindow()`
- 通勤（行／踩分鐘、地圖起點）→ `js/config.js` 嘅 `commute`；判斷邏輯 → `commuteAdvice()`
- 加重邏輯 → `js/app.js` 嘅 `progression()`
- 兩個人互睇（👫 對方分頁）→ `vPartner()`、`fetchPartner()`；對方班表自動讀取 → `partnerShift()`；一齊做 = workout／activity 嘅 `together: true`
- 休息後重排：`planDays()` 用 `gymGoal()`（週一嗰日 `days[週一].noMakeup` = 揀咗「唔使補」→ 本週 gym 目標降到 `gymMin`），本週帶氧按仲差分鐘分落帶氧日（`p.min`）；提示卡 → `replanBox()`
- 踩返屋企 + 精簡 gym：workout `mode: 'commute'`（頭 4 個動作、冇熱身同 gym 帶氧，踩單車記做 `commute: true` 嘅 cycle activity）；掣 → `commuteGymBtn()`，訓練畫面卡 → `bikeCard()`
- 活動速度／卡路里：`actEstimate()`（MET × 最近體重 × 鐘數；activity 存 `kmh`、`kcal`，只係估算）；`weeklySummaries` 有 `actKcal`
- 多間 gym：`gyms[*] = { id, name, eq: { 器材: true } }`、`gymSel`；器材清單 → `config.equipment`（相喺 `img/eq/` 或者 `img/ex/`），每個動作要咩器材 → `config.exerciseEquip`；冇機自動換 → `gymResolve()`（用 `swapOptions()` 同部位排第一嗰個），workout 有 `gym`、exercises 有 `gymFrom`；「問 Claude」完整版／精簡版 prompt → `aiPrompt()`，背景同原則 → `config.aiBackground`、`aiRules`
- 身體組成：`body[*].fat`（體脂率 %）、`muscle`（肌肉量 kg），體育館體脂磅報告用嘅，每 1–2 個月一次；分析時睇肌肉量有冇升、體脂有冇大升（目標增肌，唔係減重）
- 今日邊度酸（2D 前面／背面人體圖）→ `days[*].sore = { r: { 部位: 1 有啲酸／2 好酸 }, at }`；部位同動作對照 → `js/config.js` 嘅 `sore`（`regions`、`map`、`actMap`、`hints`）；分析 → `soreAnalysis()`。分析 log 時：酸喺練過嘅肌肉 = 正常；冇練都酸（尤其下背、上背、前臂）= 可能借錯力，對返嗰幾日做咗咩動作
- gym 帶氧／熱身可揀機 → `gymExtras.cardioChoices`、`warmupChoices`；換同部位動作 → `swapOptions()`（按 `config.sore.map` 重疊部位排，主要部位要一樣；冇 map 先用 `library.js` 嘅 `group`）；訓練畫面「🧍 睇練邊度／冇呢部機？」人體圖 → `muscleModal()`、`exLv()`

- gym／屋企時間分配：`S.split = { homeId, pct, upd }`（pct = 屋企佔幾多 %：0／25／50／75／100）；邏輯 → `placedItems()`（做唔到嘅自動去另一邊，屋企優先做單關節／核心），掣 → `splitBox()`；workout 有 `split`，每個動作有 `place: 'gym'|'home'`
- 屋企啞鈴動作（唔使凳）：`dbRow`、`floorPress`、`dbRevFly`、企住做嘅 `dbShoulderPress`；冇器材可以換先用徒手（`pushup`、`birdDog`），見 `gymResolve()`
- 每日欄位改動時間：`days[*].u`（例如 `waterMl`、`protein`、`sleepH`、`c.<格>`），同步以最後改嗰次為準
- **App 內問 AI（DeepSeek 預設 `deepseek-v4-pro`（11/29 由 flash 轉，flash 理解力唔夠；每次約 6k token、約 0.005 美金）；或阿里雲 Qwen 國際版。Gemini、Groq 唔支援香港；OpenRouter 免費模型試過唔夠聰明，已移除）**：`aiCall()`／`aiContext()`／`dayFacts()`／`AI_SYS`，OpenAI 格式 + JSON 模式。Key 只存喺手機 `localStorage.fc_ai`，唔同步唔匯出。冇輸入嘅資料寫「未記錄」，AI 唔可以當 0。每次問答記喺 `aiLog`（`q` 問題、`reply`、`plan`、`used` 有冇用、`model`）；用咗嘅訓練 workout 有 `ai: <aiLog id>`。
  - **Claude 計劃**：Claude 寫私人 repo `data/claude-plan.json`（`{at, date, reply, plans:[AI 格式 plan…]}`，最多 3 個，例如一個 activity＋一個 gym）。App 同步後變成 `aiLog` 嘅 `type:'claude'`（id `claude-<at>-<i>`），喺「今日」頂部「🧑‍🏫 Claude 今日計劃」卡顯示，㩒開始／記錄。每個 `at` 只會加一次；`date` 過咗唔會加。
- **AI 幫手記錄**：用戶喺問 AI 講食咗咩、做咗咩運動、飲水、瞓覺、步數、體重，AI 回覆 JSON 嘅 `log` → `aiApplyLog()` 自動寫入（飲品計入飲水：`day.waterAddMl` 加落今日、`day.waterMl` = 用戶講嘅總數；冇份量 AI 會估）（只限最近 7 日，重複唔記），meals／activities 有 `by: 'ai'`，`aiLog` 入面 `logged` 列出記咗咩。檢討時要核對 AI 有冇記錯
  - **🌅 每日小檢討**：過咗 4 點第一次開 App（同步完）自動做一次，`aiLog` 入面 `type: 'daily'`；計劃可以係 gym（撳開始直接入引導模式）或者 activity
  - 換動作頁：`muscleModal()`（同部位替代有相、按 gym／屋企器材篩）；「🤖 AI 幫我揀」= `mmAsk()`，`aiLog` 入面 `type: 'swap'`，AI 揀嘅動作一定要練同一個主要部位先顯示
  - workout 有 `skipped: true` 嘅動作 = 用戶撳咗跳過；`active.warm.skip`、`cardio.skip` = 跳過熱身／帶氧
  - 14 日前嘅 AI 對話會由手機搬去私人 repo 嘅 `data/ai-log-YYYY-MM.json`（女朋友：`data/ai-log-her-YYYY-MM.json`），大檢討時要一齊睇：`gh api repos/benleung2004/fitness-data/contents/data --jq '.[].name'`
  - 食物相上載咗就喺手機刪走；App 要睇先由私人 repo 攞（唔存返落手機）
  - **睇 log 時要檢查 `aiLog`**：AI 有冇違反原則（力竭、痛仲練、太多組、用咗做唔到嘅器材）、重量建議合唔合理。
  - 想 AI 以後跟你嘅建議 → 改 `js/config.js` 嘅 `coachNotes`（公開 repo，唔好寫個人數字）；供應商同預設模型 → `AI_PROVIDERS`
- **讀完 `noteForClaude` 一定要寫回條**（用戶要求，等手機清空個格）：用最新 log 嘅 `noteUpd`，寫去私人 repo 嘅 `data/claude-ack.json`（女朋友：`data/claude-ack-her.json`），唔好改 `fitness.json`：
  ```bash
  NU=$(jq .noteUpd logs/fitness-log-$(date +%F).json); NOTE=$(jq -r .noteForClaude logs/fitness-log-$(date +%F).json)
  SHA=$(gh api repos/benleung2004/fitness-data/contents/data/claude-ack.json --jq .sha 2>/dev/null) || SHA=
  jq -n --argjson nu "$NU" --arg note "$NOTE" --arg reply "一句講你做咗咩" '{noteUpd:$nu, note:$note, reply:$reply, at:(now*1000|floor)}' | base64 | tr -d '\n' > /tmp/ack.b64
  gh api -X PUT repos/benleung2004/fitness-data/contents/data/claude-ack.json -f message="claude ack" -f content="$(cat /tmp/ack.b64)" ${SHA:+-f sha=$SHA}
  ```
  App 同步時見到 `noteUpd` 一樣（即係用戶之後冇再改過）先清空，彈一下「✅ Claude 已讀」提示（用戶唔想見到回覆卡）
- 日子分界：凌晨 4 點前嘅紀錄計返前一日（`config.dayStartHour`，`today()`）
- 屋企啞鈴：gym 有 `dbKg`（一隻上晒片最重）同 `plates`（[每片 kg, 片數]）；`dbWeights()` 計出做到嘅重量，`dbCap()` 建議重量唔會超過；單手動作（`DB_ONE`：高腳杯深蹲、單手划船）可以用晒兩隻嘅片。11/29 用戶屋企換咗轉盤可調啞鈴，每隻最重 24kg、冇 `plates`：建議按 1kg 計（上限 24kg），用家自己揀最近嗰格；舊片清單由一次性 `S.dbDial` 遷移刪咗
- 快速記錄（喺「今日記錄」卡入面）：撳咗變綠、再撳取消；activity 有 `q`（gym／walk／commute／walkHome）。11/29 起冇咗「飲咗 2L 水」「瞓咗 7 粒鐘」，舊 `days[*].qk` 照留
- 📊 統計頁（v1.28.0，`vStats()`，`UI.tab='stats'`，由進度頁頂入）：4 週／12 週／全部；gym 次數、屋企訓練、總組數、活動分鐘、公里、有運動日數；每週運動分鐘棒形圖；動作表（次數、組數、最重、最近）；活動種類表；習慣（飲水達標、三餐蛋白質、食物記錄）
- 食物合併（v1.29.0）：同一日同一餐 3 個鐘內，先影相後寫名（或者相反）會合併做一條（`mealMate`／`mergeMeals`，開 App 自動合併舊紀錄）。App 嘅 AI 睇唔到相：相冇寫名就會叫用戶講食咗咩；Claude 檢討時要睇相，寫入 `claude-meals.json`。
- 身形相要用進度頁相片功能（只留手機）；11/29 兩張誤用食物相上載，Claude 已喺 fitness-data 刪咗（git 歷史仍有），App 用 migration 隱藏嗰兩條。
- 目標（11/30）：增肌、唔使減重；`goalText`／`nutritionGoal`（蛋白質每日約 100–120g）。屋企 11/30 起有瑜伽墊，可以排瞓地動作（寫喺 `aiBackground`）。
- 外觀（v1.30.0）：設定 → 🎨 外觀：跟手機／淺色／深色（`localStorage fc_theme`，只存喺部機，唔同步）。深色＝紫藍漸變玻璃，淺色＝淺色磨砂玻璃；顏色全部喺 `css/style.css` 嘅 CSS 變數。底部 tab 係浮動玻璃膠囊，漸變 pill 彈去㩒咗嘅 tab（`movePill()`）。iPhone 狀態列字色喺 `index.html` 開 App 時揀，改完外觀要完全關咗 App 再開先跟。
- 11/29 精簡（v1.27.0）：主頁「今日做咩」得一張（Claude 計劃 > 有 plan 嘅 AI 每日檢討 > App 建議），其餘收埋喺「💡 其他建議」；冇咗「唔知今日做咩」「好攰／夜更模式」掣（好攰喺每日問答揀精神）；今日點分縮做一行（`UI.splitOpen`）；圖鑑唔再係分頁，喺訓練頁入
- 手動補記（App 冇記到、用戶口述）：`logs/manual-notes.md`，分析時一齊睇

## 唔可以改嘅原則（來自原本 brief）
- 新手、以「持續」為主要成功指標，唔係減重或者健美
- 唔好建議大熱量赤字（體重本身正常）
- 唔好預設跑步做帶氧（佢唔鍾意熱同濕）；唔好建議游水（唔識游）
- 頭 4 週唔做保加利亞分腿蹲、唔做高 RPE 或者力竭
- 夜更後只做輕鬆行路同伸展
- 有痛就停相關動作，建議替代，痛持續要建議睇醫生或物理治療師
- 用字只鼓勵，唔講「失敗」，漏咗一日唔會清零 streak

## 私隱
- `logs/` 已經寫入 `.gitignore`，**唔好上載去 GitHub**
- 相片只存喺手機（IndexedDB），唔會匯出
