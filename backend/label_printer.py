"""Opt-in, loopback-only Windows spooler integration. Never forward raw client commands."""

import base64, io, os, json


def config(tenant):
    if os.name != "nt":
        return {}
    try:
        import win32print

        queues = {
            r[2]
            for r in win32print.EnumPrinters(
                win32print.PRINTER_ENUM_LOCAL | win32print.PRINTER_ENUM_CONNECTIONS
            )
        }
        opts = json.loads(os.getenv("CRM_LABEL_PRINTERS", "{}"))[tenant]
        return {
            k: v
            for k, v in opts.items()
            if k in queues
            and v["driver"] in ("Windows", "ZPL", "TSPL")
            and v["dpi"] in (203, 300, 600)
        }
    except (ImportError, ValueError, KeyError, TypeError, AttributeError, OSError):
        return {}


def allowed(tenant):
    return list(config(tenant))


def command(image, driver, width, height, copies):
    mono = image.convert("L").point(lambda x: 255 if x >= 150 else 0, "1")
    stride = (mono.width + 7) // 8
    if driver == "ZPL":
        raw = bytes(b ^ 255 for b in mono.tobytes())
        return (
            f"^XA^PW{mono.width}^LL{mono.height}^FO0,0^GFA,{len(raw)},{len(raw)},{stride},{raw.hex().upper()}^FS^PQ{copies}^XZ"
        ).encode("ascii")
    return (
        (
            f"SIZE {width:.2f} mm,{height:.2f} mm\r\nCLS\r\nBITMAP 0,0,{stride},{mono.height},0,"
        ).encode("ascii")
        + mono.tobytes()
        + f"\r\nPRINT 1,{copies}\r\n".encode("ascii")
    )


def send(tenant, name, pages, copies):
    from PIL import Image, ImageWin
    import win32print, win32ui

    opt = config(tenant)[name]
    driver = opt["driver"]
    for page in pages:
        image = Image.open(
            io.BytesIO(base64.b64decode(page.data, validate=True)), formats=["PNG"]
        )
        if image.width * image.height > 11000000:
            raise ValueError("Raster too large")
        image = image.convert("RGB")
        if driver == "Windows":
            dc = win32ui.CreateDC()
            dc.CreatePrinterDC(name)
            try:
                w = round(page.width * dc.GetDeviceCaps(88) / 25.4)
                h = round(page.height * dc.GetDeviceCaps(90) / 25.4)
                if w > dc.GetDeviceCaps(8) or h > dc.GetDeviceCaps(10):
                    raise ValueError("Load matching stock")
                dc.StartDoc("LAYA asset label")
                for _ in range(copies):
                    dc.StartPage()
                    ImageWin.Dib(image).draw(dc.GetHandleOutput(), (0, 0, w, h))
                    dc.EndPage()
                dc.EndDoc()
            finally:
                dc.DeleteDC()
        else:
            size = tuple(
                round(v * opt["dpi"] / 25.4) for v in (page.width, page.height)
            )
            payload = command(
                image.resize(size), driver, page.width, page.height, copies
            )
            handle = win32print.OpenPrinter(name)
            try:
                win32print.StartDocPrinter(handle, 1, ("LAYA asset label", None, "RAW"))
                win32print.StartPagePrinter(handle)
                if win32print.WritePrinter(handle, payload) != len(payload):
                    raise IOError("Short write")
                win32print.EndPagePrinter(handle)
                win32print.EndDocPrinter(handle)
            finally:
                win32print.ClosePrinter(handle)
