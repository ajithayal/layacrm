"""Issue a loopback-only certificate for local development. No trust-store edits."""

from datetime import datetime, timezone, timedelta
from ipaddress import ip_address
from pathlib import Path
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa


def certificate(folder, lan_address=None):
    folder.mkdir(parents=True, exist_ok=True)
    key = folder / "localhost.key"
    cert = folder / "localhost.crt"
    now = datetime.now(timezone.utc)
    addresses = [ip_address("127.0.0.1")]
    if lan_address:
        addresses.append(ip_address(lan_address))
    if key.exists() and cert.exists():
        leaf = x509.load_pem_x509_certificate(cert.read_bytes())
        names = leaf.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        if (leaf.not_valid_after_utc > now + timedelta(days=1)
                and names.get_values_for_type(x509.IPAddress) == addresses):
            return key, cert
    pk = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "localhost")])
    leaf = (
        x509.CertificateBuilder()
        .issuer_name(subject)
        .subject_name(subject)
        .serial_number(x509.random_serial_number())
        .public_key(pk.public_key())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(days=30))
        .add_extension(
            x509.SubjectAlternativeName(
                [x509.DNSName("localhost"), *(x509.IPAddress(address) for address in addresses)]
            ),
            critical=False,
        )
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .sign(pk, hashes.SHA256())
    )
    key.write_bytes(
        pk.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    key.chmod(0o600)
    cert.write_bytes(leaf.public_bytes(serialization.Encoding.PEM))
    return key, cert


if __name__ == "__main__":
    import sys

    address = sys.argv[1] if len(sys.argv) > 1 else None
    certificate(Path(".local/lan" if address else ".local"), address)
