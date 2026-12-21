"""View just one Windows-user-protected onboarding code. No code in logs, args or clipboard."""

import base64
import ctypes as c
from ctypes import wintypes as w
import json
from pathlib import Path


class Blob(c.Structure):
    _fields_ = [("size", w.DWORD), ("data", c.c_void_p)]


def protect(value, decrypt=False):
    data = base64.b64decode(value) if decrypt else value.encode()
    buffer = c.create_string_buffer(data)
    source = Blob(len(data), c.cast(buffer, c.c_void_p))
    target = Blob()
    lib = c.WinDLL("crypt32", use_last_error=True)
    operation = lib.CryptUnprotectData if decrypt else lib.CryptProtectData
    if not operation(c.byref(source), None, None, None, None, 1, c.byref(target)):
        raise c.WinError(c.get_last_error())
    try:
        result = c.string_at(target.data, target.size)
        return result.decode() if decrypt else base64.b64encode(result).decode()
    finally:
        c.memset(target.data, 0, target.size)
        c.windll.kernel32.LocalFree(c.c_void_p(target.data))


def show():
    import tkinter as tk
    from tkinter import ttk

    directory = Path(__file__).resolve().parents[1] / ".local" / "equipment-import"
    codes = json.loads((directory / "activation.dpapi").read_text("ascii"))
    frame = tk.Tk()
    frame.title("Laya Tech · Employee activation")
    frame.resizable(False, False)
    panel = ttk.Frame(frame, padding=22)
    panel.pack()
    ttk.Label(panel, text="Choose a verified employee username").pack(anchor="w")
    username = ttk.Combobox(panel, values=sorted(codes), state="readonly", width=42)
    username.pack(fill="x", pady=8)
    notice = tk.StringVar()
    timer = None

    def hide(*_):
        notice.set("")

    def reveal():
        nonlocal timer
        hide()
        alias = username.get()
        if alias not in codes:
            return
        if timer:
            frame.after_cancel(timer)
        try:
            notice.set(protect(codes[alias], True))
        except OSError:
            notice.set("Use the Windows account that ran the import.")
        timer = frame.after(30000, hide)

    username.bind("<<ComboboxSelected>>", hide)
    ttk.Button(panel, text="Show initial code for 30 seconds", command=reveal).pack(
        fill="x"
    )
    ttk.Label(panel, textvariable=notice, font=("Consolas", 12)).pack(pady=10)
    ttk.Label(
        panel,
        text="Use in the password field at localhost. Valid for 7 days from import.\n"
        "Already used or expired codes cannot sign in. Share only with the verified employee.",
    ).pack()
    frame.mainloop()


if __name__ == "__main__":
    show()
