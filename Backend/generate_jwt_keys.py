"""Generate local RSA keys for JWT development; production keys should be provisioned externally."""
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa


BASE_DIR = Path(__file__).resolve().parent
KEY_DIR = BASE_DIR / ".secrets"
PRIVATE_PATH = KEY_DIR / "jwt-private.pem"
PUBLIC_PATH = KEY_DIR / "jwt-public.pem"


def main() -> None:
    KEY_DIR.mkdir(parents=True, exist_ok=True)
    if PRIVATE_PATH.exists() or PUBLIC_PATH.exists():
        raise SystemExit("JWT key files already exist; refusing to overwrite them.")

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    PRIVATE_PATH.write_bytes(private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ))
    PUBLIC_PATH.write_bytes(private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ))
    print("Created local JWT keys in Backend/.secrets. Keep the private key outside source control.")


if __name__ == "__main__":
    main()
