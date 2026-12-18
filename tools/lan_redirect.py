"""Port 80 entry point. Credentials are handled only by the HTTPS app."""

import os
from ipaddress import ip_address, ip_network

from starlette.responses import RedirectResponse, Response

network = ip_network(os.environ["CRM_LAN_SUBNET"], strict=False)
address = ip_address(os.environ["CRM_LAN_IP"])


async def app(scope, receive, send):
    if scope["type"] != "http":
        return
    client = ip_address(scope["client"][0])
    if not client.is_loopback and client not in network:
        response = Response(status_code=403)
    elif scope["method"] not in ("GET", "HEAD"):
        response = Response(status_code=405)
    else:
        path = scope["raw_path"].decode("ascii")
        query = scope["query_string"].decode("ascii")
        response = RedirectResponse(f"https://{address}{path}" + ("?" + query if query else ""))
    await response(scope, receive, send)
