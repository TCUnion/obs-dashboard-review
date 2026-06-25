"""
whisper_worker.py — 獨立 Whisper 工作行程

由 whisper_subtitle.py（OBS Script）透過 subprocess 啟動。
將麥克風音訊即時轉換為文字，寫入輸出檔供 OBS script 讀取。

直接執行（測試用）：
    python3.11 whisper_worker.py --model small --language zh
"""

import argparse
import datetime
import os
import queue
import signal
import sys
import threading
import time

import numpy as np
import sounddevice as sd
import whisper

# ── 命令列參數 ────────────────────────────────────────────
parser = argparse.ArgumentParser(description="Whisper 語音辨識工作行程")
parser.add_argument("--model",    default="small",  help="Whisper 模型名稱（tiny/base/small/medium/large）")
parser.add_argument("--language", default="zh",     help="辨識語言（zh/en/ja，留空自動偵測）")
parser.add_argument("--device",   type=int, default=-1, help="麥克風裝置索引（-1=系統預設）")
parser.add_argument("--chunk",    type=int, default=5, help="每次辨識的音訊長度（秒）")
parser.add_argument("--output",   default="/tmp/obs_whisper_subtitle.txt", help="輸出檔案路徑")
parser.add_argument("--status",   default="/tmp/obs_whisper_status.txt",   help="狀態檔案路徑")
parser.add_argument("--timestamp", action="store_true", help="在字幕前加上時間戳記")
args = parser.parse_args()

# Whisper only knows ISO-639-1 codes ("zh"), not locale tags. The OBS UI offers
# "zh-TW" (中文（台灣）); map it down or every segment mis-recognizes.
_LANG_MAP = {"zh-TW": "zh", "zh-CN": "zh", "zh-HK": "zh"}
args.language = _LANG_MAP.get(args.language, args.language)

SAMPLE_RATE = 16000
OUTPUT_FILE  = args.output
STATUS_FILE  = args.status

# ── 全域 ──────────────────────────────────────────────────
# blocksize=1024 @ 16kHz ≈ 64ms/chunk；160 chunk ≈ 10s 緩衝。轉錄落後即時時
# 丟最舊的 audio，避免 queue 無上限成長（記憶體炸 + 字幕越來越延遲）。
MAX_QUEUE_CHUNKS = 160
_stop_event  = threading.Event()
_audio_queue = queue.Queue(maxsize=MAX_QUEUE_CHUNKS)
_model       = None


def write_status(msg: str):
    try:
        with open(STATUS_FILE, "w", encoding="utf-8") as f:
            f.write(msg)
    except Exception:
        pass
    print(f"[status] {msg}", flush=True)


def write_output(text: str):
    try:
        with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
            f.write(text)
    except Exception:
        pass


def audio_callback(indata, frames, time_info, status):
    if _stop_event.is_set():
        return
    # 非阻塞放入；滿了就丟最舊的一塊再放，保持接近即時、記憶體有上限。
    try:
        _audio_queue.put_nowait(indata.copy())
    except queue.Full:
        try:
            _audio_queue.get_nowait()
            _audio_queue.put_nowait(indata.copy())
        except queue.Empty:
            pass


def load_model():
    global _model
    write_status(f"⏳ 載入模型 {args.model}...")
    try:
        _model = whisper.load_model(args.model)
        write_status(f"✅ 模型 {args.model} 已就緒，聆聽中...")
    except Exception as e:
        write_status(f"❌ 模型載入失敗：{e}")
        _stop_event.set()


def transcription_loop():
    # Model is loaded in main() before the mic stream opens; just consume here.
    audio_buffer = []
    target_frames = SAMPLE_RATE * args.chunk

    while not _stop_event.is_set():
        try:
            chunk = _audio_queue.get(timeout=0.5)
            audio_buffer.append(chunk)

            current_frames = sum(c.shape[0] for c in audio_buffer)
            if current_frames >= target_frames:
                audio_data  = np.concatenate(audio_buffer, axis=0)
                audio_float = audio_data[:, 0].astype(np.float32)
                audio_buffer = []

                try:
                    kwargs = {"fp16": False}
                    if args.language:
                        kwargs["language"] = args.language

                    result = _model.transcribe(audio_float, **kwargs)
                    text = result.get("text", "").strip()

                    if text:
                        if args.timestamp:
                            ts = datetime.datetime.now().strftime("[%H:%M:%S] ")
                            text = ts + text
                        write_output(text)
                        write_status(f"✅ 聆聽中... 最後更新：{datetime.datetime.now().strftime('%H:%M:%S')}")

                except Exception as e:
                    write_status(f"⚠ 辨識錯誤：{e}")

        except queue.Empty:
            continue
        except Exception as e:
            write_status(f"❌ 執行緒錯誤：{e}")
            break

    write_status("⏸ 已停止")


def stdin_watcher():
    """監聽 stdin，收到 'stop' 或 EOF 時結束"""
    try:
        for line in sys.stdin:
            if line.strip().lower() == "stop":
                _stop_event.set()
                break
    except Exception:
        pass
    _stop_event.set()


def main():
    # 優雅終止
    def _sig(signum, frame):
        _stop_event.set()
    signal.signal(signal.SIGTERM, _sig)
    signal.signal(signal.SIGINT, _sig)

    # 啟動 stdin 監聽執行緒
    t_stdin = threading.Thread(target=stdin_watcher, daemon=True)
    t_stdin.start()

    # 先載入模型（30s+），期間不開麥克風，否則 audio_callback 會在載入期間
    # 把 queue 填滿（即便有上限，也是浪費的舊音訊）。
    load_model()
    if _stop_event.is_set():
        write_status("❌ 模型載入失敗，結束")
        sys.exit(1)

    # 啟動麥克風串流
    device = None if args.device < 0 else args.device
    write_status("⏳ 開啟麥克風...")
    try:
        stream = sd.InputStream(
            samplerate=SAMPLE_RATE,
            channels=1,
            dtype="float32",
            device=device,
            callback=audio_callback,
            blocksize=1024
        )
        stream.start()
    except Exception as e:
        write_status(f"❌ 無法開啟麥克風：{e}")
        sys.exit(1)

    # 執行辨識迴圈（阻塞）
    try:
        transcription_loop()
    finally:
        stream.stop()
        stream.close()
        write_status("⏸ 工作行程結束")
        # 清除輸出檔
        write_output("")


if __name__ == "__main__":
    main()
