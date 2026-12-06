"""
Civitai's image server, as the server asks it directly: only its own
addresses, over https, plainly written - a video's still (api/images.py), an
original sent into img2img (scheduler/load.py, #299), an original saved
(api/images.py, #130). Nothing else is asked for first; Civitai's own
redirects, to its storage, are followed.
"""
import ipaddress
import re
import socket
from typing import Optional
from urllib.parse import urlparse

IMAGE_HOST = "image.civitai.com"

# The characters an address may hold (RFC 3986): no backslash, no space or
# control, nothing outside ASCII. Python's urlparse and urllib3 - which
# requests asks with - read one written otherwise as two different hosts.
PLAIN_ADDRESS = re.compile(r"[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]*\Z")


def _https_host(url: str) -> Optional[str]:
    """
    The host `url` names, lowercased, when it is over https and plainly
    written: only an address's own characters, no user part, no port but
    443, and the same host to urlparse and to urllib3, which requests
    connects with. None otherwise.
    """
    url = url or ""
    if not PLAIN_ADDRESS.match(url):
        return None
    parsed = urlparse(url)
    try:
        port = parsed.port
    except ValueError:
        return None
    if parsed.scheme != "https" or "@" in parsed.netloc or port not in (None, 443) or not parsed.hostname:
        return None
    try:
        from urllib3.util import parse_url
        host = (parse_url(url).host or "").lower()
    except Exception:
        return None
    return host if host == parsed.hostname else None


def is_image_address(url: str) -> bool:
    """
    Whether `url` is Civitai's image server, over https, plainly written:
    only an address's own characters, no user part, no port but 443, and
    the same host to urlparse and to urllib3, which requests connects with.
    """
    return _https_host(url) == IMAGE_HOST


def is_public_address(url: str, resolve=socket.getaddrinfo) -> bool:
    """
    Whether `url` is over https, plainly written, and every address its host
    resolves to is a public one - not loopback, private, link-local,
    reserved or otherwise kept off the internet: where a redirect from
    Civitai's image server may lead (#130). Any host, so a move of Civitai's
    storage is followed (model_manager/civitai/AGENTS.md, "image.civitai.com
    answers each address with one redirect"); never a machine on the WebUI's
    own network. A host that does not resolve is not public.
    """
    host = _https_host(url)
    if not host:
        return False
    try:
        found = resolve(host, 443, proto=socket.IPPROTO_TCP)
    except (OSError, UnicodeError):
        return False
    addresses = [info[4][0] for info in found or []]
    if not addresses:
        return False
    for address in addresses:
        try:
            ip = ipaddress.ip_address(address.split("%", 1)[0])
        except ValueError:
            return False
        if not all(one.is_global and not one.is_multicast for one in (ip, *_carried(ip))):
            return False
    return True


# NAT64's well-known prefix: an IPv4 address in its last 32 bits (RFC 6052).
_NAT64 = ipaddress.ip_network("64:ff9b::/96")


def _carried(ip) -> tuple:
    """
    The IPv4 addresses an IPv6 address carries - mapped (::ffff:), 6to4
    (2002::/16), NAT64 (64:ff9b::) - each judged as itself: Python 3.10's
    is_global reads 6to4 by its own prefix alone, and neither Python reads
    NAT64's, so 64:ff9b::a00:1 passed for public while it reaches 10.0.0.1.
    """
    if ip.version != 6:
        return ()
    carried = [ip.ipv4_mapped, ip.sixtofour]
    if ip in _NAT64:
        carried.append(ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF))
    return tuple(one for one in carried if one is not None)
