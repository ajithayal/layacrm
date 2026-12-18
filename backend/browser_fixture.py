"""Loopback-only disposable browser fixture. Never opens the real workspace."""
import os
from tempfile import TemporaryDirectory
from pathlib import Path
import uvicorn

if __name__=="__main__":
    with TemporaryDirectory() as temp:
        os.environ['DATABASE_URL']='sqlite:///'+Path(temp,'browser.db').as_posix()
        from .main import app,engine,Session,Registration,register
        with Session(engine) as db:
            for i,role in enumerate(["MD","Manager","Team Leader","Team Member"]):
                register(db,Registration(name=role+" Test",email=f"test{i}@example.org",branch="Test HQ",
                    role=role,password="test-browser-only",department="Sales" if i!=1 else "Accounts"),first=i==0)
            register(db,Registration(name="Support Test",email="support@example.org",branch="Test HQ",
                password="test-browser-only",department="Support"))
            db.commit()
        uvicorn.run(app,host='127.0.0.1',port=8011)
        engine.dispose()
