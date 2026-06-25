"""
ai_chat_assistant.py — OBS Studio Python Script
整合 Claude API，自動回應直播聊天室訊息，顯示於 OBS Text Source。

安裝依賴（在 OBS 使用的 Python 環境中執行）：
    pip install anthropic websocket-client

支援的聊天室來源：
    - Twitch（透過 IRC over WebSocket）
    - 可擴充支援 YouTube、Kick 等

使用方式：
    1. 在 OBS → 工具 → 腳本 → 加入此檔案
    2. 建立兩個 Text (GDI+) Source：
       - 「聊天問題」：顯示觀眾的問題
       - 「AI 回應」：顯示 Claude 的回答
    3. 填入 Claude API Key 與 Twitch 設定
    4. 點「連線」開始監聽
"""

import obspython as obs
import os
import threading
import queue
import json
import re
import time
import datetime

# ── 可選依賴 ──────────────────────────────────────────
try:
    import anthropic
    ANTHROPIC_OK = True
except ImportError:
    ANTHROPIC_OK = False

try:
    import websocket
    WS_OK = True
except ImportError:
    WS_OK = False

DEPS_OK = ANTHROPIC_OK and WS_OK
DEPS_ERROR = []
if not ANTHROPIC_OK:
    DEPS_ERROR.append("anthropic")
if not WS_OK:
    DEPS_ERROR.append("websocket-client")

# ── 全域設定 ──────────────────────────────────────────
_api_key          = ""
_question_source  = ""   # 顯示觀眾問題的 Text Source
_answer_source    = ""   # 顯示 AI 回應的 Text Source
_status_source    = ""   # 可選：顯示狀態的 Text Source
_twitch_channel   = ""
_trigger_keyword  = "!ai"    # 觀眾用這個關鍵字觸發 AI
_system_prompt    = (
    "你是一個友善的直播助手。直播主正在進行直播，"
    "請簡潔回答觀眾的問題（100字以內），使用繁體中文。"
    "保持輕鬆有趣的語氣。"
)
_max_tokens       = 200
_cooldown_seconds = 10   # 每次回應後的冷卻時間（防止洗版）
_enabled          = True

_last_response_time = 0
_ws_thread          = None
_ws_app             = None   # 模組級 WebSocketApp 引用，供 _disconnect 主動關閉
_stop_event         = threading.Event()
_pending_questions  = queue.Queue(maxsize=5)
_ai_thread          = None
_status_text        = "⏸ 未連線"

# ─────────────────── OBS Callbacks ───────────────────

def script_description():
    if not DEPS_OK:
        missing = "、".join(DEPS_ERROR)
        return (
            f"<b style='color:red'>⚠ 缺少依賴套件</b><br>"
            f"請執行：<code>pip install {' '.join(DEPS_ERROR)}</code><br><br>"
            f"缺少：{missing}"
        )
    return (
        "<b>Claude AI 聊天室助手</b><br>"
        "監聽 Twitch 聊天室，當觀眾輸入觸發關鍵字時，"
        "自動呼叫 Claude API 生成回應並顯示於 OBS。<br><br>"
        "<b>使用範例：</b><br>"
        "觀眾輸入 <code>!ai 今天直播什麼遊戲？</code><br>"
        "→ AI 自動回答並顯示在畫面上"
    )


def script_defaults(settings):
    obs.obs_data_set_default_string(settings, "api_key", "")
    obs.obs_data_set_default_string(settings, "question_source", "")
    obs.obs_data_set_default_string(settings, "answer_source", "")
    obs.obs_data_set_default_string(settings, "status_source", "")
    obs.obs_data_set_default_string(settings, "twitch_channel", "")
    obs.obs_data_set_default_string(settings, "trigger_keyword", "!ai")
    obs.obs_data_set_default_string(
        settings, "system_prompt",
        "你是一個友善的直播助手。簡潔回答觀眾問題（100字以內），使用繁體中文。"
    )
    obs.obs_data_set_default_int(settings, "max_tokens", 200)
    obs.obs_data_set_default_int(settings, "cooldown_seconds", 10)
    obs.obs_data_set_default_bool(settings, "enabled", True)


def script_load(settings):
    _apply_settings(settings)
    obs.timer_add(_poll_ai_queue, 100)


def script_unload():
    obs.timer_remove(_poll_ai_queue)
    _disconnect()


def script_update(settings):
    _apply_settings(settings)


def script_properties():
    props = obs.obs_properties_create()

    if not DEPS_OK:
        missing = " ".join(DEPS_ERROR)
        obs.obs_properties_add_text(
            props, "install_cmd",
            f"pip install {missing}",
            obs.OBS_TEXT_DEFAULT
        )
        return props

    # ── API Key ───────────────────────────────────────
    # Preferred: set the ANTHROPIC_API_KEY env var (keeps the key out of the OBS
    # scene/script settings JSON). This field is a fallback only.
    obs.obs_properties_add_text(
        props, "api_key",
        "Claude API Key（建議改用 ANTHROPIC_API_KEY 環境變數）",
        obs.OBS_TEXT_PASSWORD   # 隱藏顯示
    )

    # ── Source 選擇 ───────────────────────────────────
    def _add_source_list(key, label):
        lst = obs.obs_properties_add_list(
            props, key, label,
            obs.OBS_COMBO_TYPE_EDITABLE,
            obs.OBS_COMBO_FORMAT_STRING
        )
        obs.obs_property_list_add_string(lst, "── 不顯示 ──", "")

        def _enum(param, source):
            sid = obs.obs_source_get_unversioned_id(source)
            if sid in ("text_gdiplus", "text_ft2_source"):
                name = obs.obs_source_get_name(source)
                obs.obs_property_list_add_string(lst, name, name)
            return True
        obs.obs_enum_sources(_enum, None)
        return lst

    _add_source_list("question_source", "問題顯示 Source（觀眾問題）")
    _add_source_list("answer_source",   "回應顯示 Source（AI 回答）")
    _add_source_list("status_source",   "狀態顯示 Source（可選）")

    # ── Twitch 設定 ───────────────────────────────────
    obs.obs_properties_add_text(
        props, "twitch_channel",
        "Twitch 頻道名稱（例：ninja）",
        obs.OBS_TEXT_DEFAULT
    )
    obs.obs_properties_add_text(
        props, "trigger_keyword",
        "觸發關鍵字（例：!ai）",
        obs.OBS_TEXT_DEFAULT
    )

    # ── AI 設定 ───────────────────────────────────────
    obs.obs_properties_add_text(
        props, "system_prompt",
        "系統提示詞（AI 角色設定）",
        obs.OBS_TEXT_MULTILINE
    )
    obs.obs_properties_add_int(
        props, "max_tokens",
        "最大回應長度（tokens）",
        50, 1000, 50
    )
    obs.obs_properties_add_int(
        props, "cooldown_seconds",
        "回應冷卻時間（秒）",
        0, 120, 5
    )

    # ── 啟用開關 ─────────────────────────────────────
    obs.obs_properties_add_bool(props, "enabled", "啟用 AI 回應")

    # ── 控制按鈕 ─────────────────────────────────────
    obs.obs_properties_add_button(
        props, "btn_connect", "🔗 連線 Twitch", _on_connect_click
    )
    obs.obs_properties_add_button(
        props, "btn_disconnect", "✂ 中斷連線", _on_disconnect_click
    )
    obs.obs_properties_add_button(
        props, "btn_test", "🧪 測試 AI 回應", _on_test_click
    )
    obs.obs_properties_add_button(
        props, "btn_clear", "🗑 清除畫面", _on_clear_click
    )

    return props


# ─────────────────── 按鈕 Callbacks ──────────────────

def _on_connect_click(props, prop):
    if not _twitch_channel:
        _update_status("⚠ 請填入 Twitch 頻道名稱")
        return False
    if not _api_key:
        _update_status("⚠ 請填入 Claude API Key")
        return False
    _connect_twitch()
    return False


def _on_disconnect_click(props, prop):
    _disconnect()
    return False


def _on_test_click(props, prop):
    test_question = "請簡短介紹你自己"
    _enqueue_question("測試觀眾", test_question)
    return False


def _on_clear_click(props, prop):
    _set_text(_question_source, "")
    _set_text(_answer_source, "")
    _set_text(_status_source, "")
    return False


# ─────────────────── 核心邏輯 ────────────────────────

def _apply_settings(settings):
    global _api_key, _question_source, _answer_source, _status_source
    global _twitch_channel, _trigger_keyword, _system_prompt
    global _max_tokens, _cooldown_seconds, _enabled

    # Prefer the ANTHROPIC_API_KEY env var (not persisted in the scene/script JSON);
    # fall back to the script-settings field so existing setups keep working.
    _api_key          = os.environ.get("ANTHROPIC_API_KEY") or obs.obs_data_get_string(settings, "api_key")
    _question_source  = obs.obs_data_get_string(settings, "question_source")
    _answer_source    = obs.obs_data_get_string(settings, "answer_source")
    _status_source    = obs.obs_data_get_string(settings, "status_source")
    _twitch_channel   = obs.obs_data_get_string(settings, "twitch_channel")
    _trigger_keyword  = obs.obs_data_get_string(settings, "trigger_keyword") or "!ai"
    _system_prompt    = obs.obs_data_get_string(settings, "system_prompt") or (
        "你是一個友善的直播助手。簡潔回答觀眾問題（100字以內）。"
    )
    _max_tokens       = obs.obs_data_get_int(settings, "max_tokens") or 200
    _cooldown_seconds = obs.obs_data_get_int(settings, "cooldown_seconds") or 10
    _enabled          = obs.obs_data_get_bool(settings, "enabled")


# ── Twitch IRC over WebSocket ─────────────────────────

TWITCH_IRC_WS = "wss://irc-ws.chat.twitch.tv:443"

def _connect_twitch():
    global _ws_thread, _stop_event

    _stop_event.clear()
    _update_status(f"🔄 正在連線 #{_twitch_channel}...")

    _ws_thread = threading.Thread(
        target=_twitch_ws_loop,
        daemon=True,
        name="TwitchWS"
    )
    _ws_thread.start()

    # 同時啟動 AI 回應執行緒
    _start_ai_thread()


_RECONNECT_BASE_SEC = 5
_RECONNECT_MAX_SEC = 60


def _twitch_ws_loop():
    """以匿名方式連線 Twitch IRC（不需 OAuth 即可讀取公開聊天室）。

    重連在「本執行緒」內以 capped backoff 處理：run_forever() 返回（斷線）後等待
    再重試。舊版在 on_close 裡 time.sleep + _connect_twitch()，會在垂死的 callback
    裡再 spawn 一條新執行緒（執行緒層層疊加），且 sleep 不理 _stop_event。
    """
    global _ws_app
    state = {"backoff": _RECONNECT_BASE_SEC}

    def on_open(ws):
        state["backoff"] = _RECONNECT_BASE_SEC  # connected OK → reset backoff
        ws.send("PASS oauth:_")
        ws.send("NICK justinfan12345")   # justinfan = 匿名帳號前綴
        ws.send(f"JOIN #{_twitch_channel.lower()}")
        _update_status(f"✅ 已加入 #{_twitch_channel} 聊天室")

    def on_message(ws, message):
        _handle_irc_message(ws, message)

    def on_error(ws, error):
        _update_status(f"❌ WebSocket 錯誤：{error}")

    while not _stop_event.is_set():
        ws_app = websocket.WebSocketApp(
            TWITCH_IRC_WS,
            on_open=on_open,
            on_message=on_message,
            on_error=on_error,
        )
        _ws_app = ws_app

        try:
            ws_app.run_forever(ping_interval=30, ping_timeout=10)
        except Exception as e:
            _update_status(f"❌ 連線失敗：{e}")

        if _stop_event.is_set():
            break

        wait = state["backoff"]
        _update_status(f"⚠ 連線中斷，{wait} 秒後重連...")
        if _stop_event.wait(wait):  # True → stop requested during the wait
            break
        state["backoff"] = min(state["backoff"] * 2, _RECONNECT_MAX_SEC)


def _handle_irc_message(ws, raw: str):
    """解析 Twitch IRC 訊息，篩選觸發關鍵字的聊天訊息"""
    for line in raw.strip().split("\r\n"):
        # 回應 IRC 層 PING（websocket-client 只自動回 WS 協定層 ping，不回 IRC PING）
        # 不回 → Twitch 每 ~5 分鐘斷線。用 continue 不 return，否則同一 frame 內
        # PING 後面的 PRIVMSG 會整批被丟掉。
        if line.startswith("PING"):
            ws.send("PONG :tmi.twitch.tv")
            continue

        # 解析 PRIVMSG（聊天訊息）
        # 格式：:username!username@username.tmi.twitch.tv PRIVMSG #channel :message
        match = re.match(
            r":(\w+)!\w+@\w+\.tmi\.twitch\.tv PRIVMSG #\w+ :(.+)",
            line
        )
        if not match:
            continue

        username = match.group(1)
        message  = match.group(2).strip()

        # 檢查觸發關鍵字
        keyword  = _trigger_keyword.lower()
        msg_lower = message.lower()

        if not msg_lower.startswith(keyword):
            continue

        # 提取問題（去掉觸發關鍵字）
        question = message[len(_trigger_keyword):].strip()
        if not question:
            question = "你好！"

        _enqueue_question(username, question)


def _enqueue_question(username: str, question: str):
    """將問題放入佇列（若滿則丟棄最舊的）"""
    item = {"username": username, "question": question, "time": time.time()}
    try:
        _pending_questions.put_nowait(item)
    except queue.Full:
        try:
            _pending_questions.get_nowait()  # 丟棄最舊的
            _pending_questions.put_nowait(item)
        except queue.Empty:
            pass


# ── AI 回應 ───────────────────────────────────────────

def _start_ai_thread():
    global _ai_thread
    if _ai_thread and _ai_thread.is_alive():
        return
    _ai_thread = threading.Thread(
        target=_ai_response_worker,
        daemon=True,
        name="AIWorker"
    )
    _ai_thread.start()


def _ai_response_worker():
    """背景執行緒：從佇列取問題 → 呼叫 Claude → 結果放回主線程佇列"""
    global _pending_questions
    while not _stop_event.is_set():
        try:
            item = _pending_questions.get(timeout=1.0)
        except queue.Empty:
            continue

        if not _enabled:
            continue

        # 冷卻時間檢查
        now = time.time()
        global _last_response_time
        elapsed = now - _last_response_time
        if elapsed < _cooldown_seconds:
            wait = _cooldown_seconds - elapsed
            _update_status(f"⏳ 冷卻中，{wait:.0f} 秒後可再次回應")
            # Interruptible: wake immediately on shutdown instead of blocking the
            # full cooldown. wait() returns True when _stop_event is set.
            if _stop_event.wait(wait):
                break

        username = item["username"]
        question = item["question"]

        _set_text(_question_source, f"💬 {username}：{question}")
        _set_text(_answer_source,   "⏳ AI 思考中...")

        try:
            response_text = _call_claude(question)
            _set_text(_answer_source, f"🤖 {response_text}")
            _last_response_time = time.time()
            _update_status(
                f"✅ 已回應 {username} | "
                f"{datetime.datetime.now().strftime('%H:%M:%S')}"
            )
        except Exception as e:
            _set_text(_answer_source, f"⚠ AI 回應失敗：{e}")
            _update_status(f"❌ Claude API 錯誤：{e}")


def _call_claude(question: str) -> str:
    """呼叫 Claude API 取得回應"""
    if not ANTHROPIC_OK:
        raise RuntimeError("anthropic 套件未安裝")

    client = anthropic.Anthropic(api_key=_api_key)

    message = client.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=_max_tokens,
        system=_system_prompt,
        messages=[
            {"role": "user", "content": question}
        ]
    )

    return message.content[0].text.strip()


# ── 主線程輪詢（OBS 要求 UI 更新必須在主線程）─────────────

_main_queue = queue.Queue()


def _poll_ai_queue():
    """OBS timer callback（主線程），處理需要更新 Source 的任務"""
    try:
        while True:
            task = _main_queue.get_nowait()
            task_type = task.get("type")
            if task_type == "set_text":
                _set_text_direct(task["source"], task["text"])
    except queue.Empty:
        pass


def _disconnect():
    global _ws_app
    _stop_event.set()
    # run_forever() 不會因 _stop_event 退出，必須主動 close()，否則 socket + thread
    # 洩漏到 OBS 退出。
    if _ws_app is not None:
        try:
            _ws_app.close()
        except Exception:
            pass
        _ws_app = None
    _update_status("⏸ 已中斷連線")


# ─────────────────── 工具函式 ────────────────────────

def _update_status(text: str):
    global _status_text
    _status_text = text
    _set_text(_status_source, text)


def _set_text(source_name: str, text: str):
    """更新 OBS Text Source（可在任意執行緒呼叫）

    OBS 的 Python binding 不是 thread-safe：obs_source_update 等只能在主執行緒跑。
    背景執行緒（AI worker / WebSocket）改把任務丟進 _main_queue，由 _poll_ai_queue
    這個 OBS timer（每 100ms，主執行緒）drain。直接在背景執行緒呼叫會隨機 crash /
    資料毀損。
    """
    if not source_name:
        return
    try:
        if threading.current_thread() is threading.main_thread():
            _set_text_direct(source_name, text)
        else:
            _main_queue.put({"type": "set_text", "source": source_name, "text": text})
    except Exception:
        pass


def _set_text_direct(source_name: str, text: str):
    """直接更新 OBS Text Source 內容"""
    source = obs.obs_get_source_by_name(source_name)
    if source is None:
        return
    try:
        data = obs.obs_data_create()
        obs.obs_data_set_string(data, "text", text)
        obs.obs_source_update(source, data)
    finally:
        obs.obs_data_release(data)
        obs.obs_source_release(source)
