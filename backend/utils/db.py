import os, sqlite3
from flask import g
from pathlib import Path

_root = Path(__file__).resolve().parent.parent.parent
DATABASE = str(_root / 'DataBase' / 'music_store.db')

def get_db():
    db = getattr(g, '_database', None)
    if db is None:
        if not os.path.exists(DATABASE):
            raise FileNotFoundError(f"データベースが見つかりません: {DATABASE}\n")
        db = g._database = sqlite3.connect(DATABASE)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
    return db

def close_db(error=None):
    """リクエスト終了時にDB接続を閉じる"""
    db = g.pop('_database', None)
    if db is not None:
        db.close()

def query_db(query, args=(), one=False):
    cur = get_db().execute(query, args)
    rv = cur.fetchall()
    cur.close()
    if one:
        if rv:
            return rv[0]
        else:
            return None
    else:
        return rv