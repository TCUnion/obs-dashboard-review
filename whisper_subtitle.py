"""
whisper_subtitle.py — OBS Studio Python Script
即時語音轉字幕，透過外部 whisper_worker.py 行程執行 Whisper 辨識。

架構：
    OBS Script (此檔) ←→ subprocess whisper_worker.py
                       ↕ /tmp/obs_whisper_subtitle.txt
                       ↕ /tmp/obs_whisper_status.txt

安裝依賴（在系統 Python 3.11 執行，非 OBS 內部）：
    /opt/homebrew/bin/pip3.11 install openai-whisper sounddevice numpy

使用方式：
    1. 建立 Text (FreeType 2) Source，命名「字幕」
    2. 在腳本設定輸入 Source 名稱、選擇模型與語言
    3. 點「▶ 開始聆聽」
"""

import obspython as obs
import os
import subprocess
import sys
import threading
import time

# ── 設定 ─────────────────────────────────────────────────
PYTHON_EXEC   = "/opt/homebrew/bin/python3.11"
WORKER_SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "whisper_worker.py")
OUTPUT_FILE   = "/tmp/obs_whisper_subtitle.txt"
STATUS_FILE   = "/tmp/obs_whisper_status.txt"
POLL_INTERVAL = 500   # ms，輪詢輸出檔的間隔

# ── 全域狀態 ──────────────────────────────────────────────
_source_name    = ""
_model_name     = "small"
_language       = "zh"
_device_index   = -1
_chunk_seconds  = 5
_show_timestamp = True

_worker_proc    = None   # subprocess.Popen
_last_text      = ""
_last_mtime     = 0.0
_poll_active    = False


# ─────────────────── OBS Callbacks ───────────────────────

def script_description():
    return (
        "<b>Whisper 即時字幕</b><br>"
        "使用 OpenAI Whisper 將麥克風語音轉換為字幕，"
        "顯示於指定的 Text Source。<br><br>"
        "<b>需求：</b>先在終端機執行<br>"
        "<code>/opt/homebrew/bin/pip3.11 install openai-whisper sounddevice numpy</code>"
    )


def script_defaults(settings):
    obs.obs_data_set_default_string(settings, "source_name", "字幕")
    obs.obs_data_set_default_string(settings, "model_name",  "small")
    obs.obs_data_set_default_string(settings, "language",    "zh")
    obs.obs_data_set_default_int   (settings, "device_index", -1)
    obs.obs_data_set_default_int   (settings, "chunk_seconds", 5)
    obs.obs_data_set_default_bool  (settings, "show_timestamp", True)


def script_load(settings):
    _apply_settings(settings)
    obs.timer_add(_poll_output, POLL_INTERVAL)


def script_unload():
    obs.timer_remove(_poll_output)
    _stop_worker()


def script_update(settings):
    _apply_settings(settings)


def script_properties():
    props = obs.obs_properties_create()

    # ── Text Source ──────────────────────────────────────
    src_list = obs.obs_properties_add_list(
        props, "source_name", "字幕 Text Source",
        obs.OBS_COMBO_TYPE_EDITABLE,
        obs.OBS_COMBO_FORMAT_STRING
    )
    obs.obs_property_list_add_string(src_list, "── 請選擇 ──", "")

    def _enum(param, source):
        sid = obs.obs_source_get_unversioned_id(source)
        if sid in ("text_gdiplus", "text_ft2_source"):
            name = obs.obs_source_get_name(source)
            obs.obs_property_list_add_string(src_list, name, name)
        return True
    obs.obs_enum_sources(_enum, None)

    # ── 麥克風（索引）────────────────────────────────────
    obs.obs_properties_add_int(
        props, "device_index", "麥克風裝置索引（-1=系統預設）",
        -1, 32, 1
    )

    # ── Whisper 模型 ─────────────────────────────────────
    model_list = obs.obs_properties_add_list(
        props, "model_name", "Whisper 模型",
        obs.OBS_COMBO_TYPE_LIST,
        obs.OBS_COMBO_FORMAT_STRING
    )
    for m, desc in [
        ("tiny",   "tiny   — 最快，~39MB"),
        ("base",   "base   — 快速，~74MB"),
        ("small",  "small  — 建議，~244MB"),
        ("medium", "medium — 高準確，~769MB"),
        ("large",  "large  — 最準確，~1.5GB"),
    ]:
        obs.obs_property_list_add_string(model_list, desc, m)

    # ── 語言 ─────────────────────────────────────────────
    lang_list = obs.obs_properties_add_list(
        props, "language", "辨識語言",
        obs.OBS_COMBO_TYPE_LIST,
        obs.OBS_COMBO_FORMAT_STRING
    )
    for code, name in [
        ("",      "自動偵測"),
        ("zh",    "中文（普通話）"),
        ("zh-TW", "中文（台灣）"),
        ("en",    "英文"),
        ("ja",    "日文"),
    ]:
        obs.obs_property_list_add_string(lang_list, name, code)

    # ── 音訊片段長度 ─────────────────────────────────────
    obs.obs_properties_add_int(
        props, "chunk_seconds", "辨識片段長度（秒）", 2, 30, 1
    )

    # ── 時間戳記 ─────────────────────────────────────────
    obs.obs_properties_add_bool(props, "show_timestamp", "顯示時間戳記")

    # ── 按鈕 ─────────────────────────────────────────────
    obs.obs_properties_add_button(props, "btn_start", "▶ 開始聆聽", _on_start)
    obs.obs_properties_add_button(props, "btn_stop",  "⏹ 停止聆聽", _on_stop)
    obs.obs_properties_add_button(props, "btn_clear", "🗑 清除字幕", _on_clear)

    return props


# ─────────────────── 按鈕 Callbacks ──────────────────────

def _on_start(props, prop):
    _start_worker()
    return False


def _on_stop(props, prop):
    _stop_worker()
    return False


def _on_clear(props, prop):
    _set_text("")
    global _last_text
    _last_text = ""
    return False


# ─────────────────── Worker 管理 ─────────────────────────

def _start_worker():
    global _worker_proc

    if _worker_proc and _worker_proc.poll() is None:
        return  # 已在執行

    if not _source_name:
        print("[whisper] 請先設定字幕 Source 名稱", flush=True)
        return

    cmd = [
        PYTHON_EXEC,
        WORKER_SCRIPT,
        "--model",    _model_name,
        "--language", _language,
        "--device",   str(_device_index),
        "--chunk",    str(_chunk_seconds),
        "--output",   OUTPUT_FILE,
        "--status",   STATUS_FILE,
    ]
    if _show_timestamp:
        cmd.append("--timestamp")

    try:
        _worker_proc = subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        # 在背景執行緒記錄 worker stdout
        t = threading.Thread(target=_log_worker_output, daemon=True)
        t.start()
        print(f"[whisper] Worker 已啟動（PID {_worker_proc.pid}）", flush=True)
    except Exception as e:
        print(f"[whisper] 無法啟動 worker：{e}", flush=True)


def _stop_worker():
    global _worker_proc
    p = _worker_proc
    if p is None:
        return
    _worker_proc = None  # clear first so _poll_output won't re-report this proc
    try:
        if p.poll() is None:
            # Ask it to stop, then escalate: short wait → terminate → kill, each with a
            # brief wait so we don't block the OBS UI thread for 5s or leave a zombie.
            try:
                if p.stdin:
                    p.stdin.write("stop\n")
                    p.stdin.flush()
            except Exception:
                pass
            try:
                p.wait(timeout=2)
            except subprocess.TimeoutExpired:
                p.terminate()
                try:
                    p.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    p.kill()
                    try:
                        p.wait(timeout=1)
                    except Exception:
                        pass
    except Exception:
        pass
    print("[whisper] Worker 已停止", flush=True)


def _log_worker_output():
    """將 worker 的 stdout 轉到 OBS Script Log"""
    if _worker_proc is None:
        return
    try:
        for line in _worker_proc.stdout:
            print(f"[whisper_worker] {line.rstrip()}", flush=True)
    except Exception:
        pass


# ─────────────────── 輪詢輸出檔 ──────────────────────────

def _poll_output():
    """每 POLL_INTERVAL ms 由 OBS timer 呼叫，讀取 worker 輸出並更新 Source"""
    global _last_text, _last_mtime, _worker_proc

    # ── 輸出檔 ──────────────────────────────────────────
    try:
        mtime = os.path.getmtime(OUTPUT_FILE)
        if mtime != _last_mtime:
            _last_mtime = mtime
            with open(OUTPUT_FILE, "r", encoding="utf-8") as f:
                text = f.read().strip()
            if text != _last_text:
                _last_text = text
                _set_text(text)
    except FileNotFoundError:
        pass
    except Exception as e:
        print(f"[whisper] 讀取輸出檔錯誤：{e}", flush=True)

    # ── Worker 狀態 ─────────────────────────────────────
    if _worker_proc and _worker_proc.poll() is not None:
        # Log once and drop the reference; otherwise this fires every 500ms forever.
        print(f"[whisper] Worker 意外結束（return code {_worker_proc.returncode}）", flush=True)
        _worker_proc = None


# ─────────────────── 工具函式 ────────────────────────────

def _apply_settings(settings):
    global _source_name, _model_name, _language
    global _device_index, _chunk_seconds, _show_timestamp
    _source_name    = obs.obs_data_get_string(settings, "source_name")
    _model_name     = obs.obs_data_get_string(settings, "model_name") or "small"
    _language       = obs.obs_data_get_string(settings, "language")
    _device_index   = obs.obs_data_get_int   (settings, "device_index")
    _chunk_seconds  = obs.obs_data_get_int   (settings, "chunk_seconds") or 5
    _show_timestamp = obs.obs_data_get_bool  (settings, "show_timestamp")


def _set_text(text: str):
    if not _source_name:
        return
    source = obs.obs_get_source_by_name(_source_name)
    if source is None:
        return
    try:
        data = obs.obs_data_create()
        obs.obs_data_set_string(data, "text", text)
        obs.obs_source_update(source, data)
    finally:
        obs.obs_data_release(data)
        obs.obs_source_release(source)
