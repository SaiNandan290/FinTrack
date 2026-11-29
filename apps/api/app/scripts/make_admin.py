"""Grant or revoke administrator rights from the server's own shell (needs access to the server / database).

    python -m app.scripts.make_admin --email you@example.com
    python -m app.scripts.make_admin --email you@example.com --revoke
"""
import argparse
import sys

from .. import migrate
from ..db import Base, SessionLocal, engine
from ..models import AuditLog, User


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True)
    ap.add_argument("--revoke", action="store_true")
    a = ap.parse_args()
    Base.metadata.create_all(engine)
    migrate.run(engine)
    with SessionLocal() as db:
        user = db.query(User).filter_by(email=a.email.lower()).first()
        if not user:
            sys.exit("No account with that e-mail. Register in the app first, then run this again.")
        user.is_admin = not a.revoke
        db.add(AuditLog(user_id=user.id, action="admin_revoked" if a.revoke else "admin_granted", detail="server command"))
        db.commit()
    print(f"{a.email}: administrator {'removed' if a.revoke else 'granted'}. Sign out and in again in the app if it is open.")


if __name__ == "__main__":
    main()
