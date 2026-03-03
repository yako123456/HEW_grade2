from utils.db import query_db, get_db
import sqlite3


def get_play_history(user_id):
    """再生履歴を取得
    
    Args:
        user_id: ユーザーID
        
    Returns:
        list: 再生履歴
    """
    tracks = query_db(
        """
        SELECT ph.played_at, t.*, u.username
        FROM play_history ph
        JOIN track t ON ph.track_id = t.track_id
        JOIN user u ON t.user_id = u.user_id
        WHERE ph.user_id = ?
        ORDER BY ph.played_at DESC
        LIMIT 50
        """,
        (user_id,)
    )
    
    return tracks


def get_purchase_history(user_id):
    """購入履歴を取得
    
    Args:
        user_id: ユーザーID
        
    Returns:
        list: 購入履歴
    """
    purchases = query_db(
        """
        SELECT p.purchased_at, p.price_at_buy, t.*, u.username
        FROM purchase p
        JOIN track t ON p.track_id = t.track_id
        JOIN user u ON t.user_id = u.user_id
        WHERE p.user_id = ?
        ORDER BY p.purchased_at DESC
        """,
        (user_id,)
    )
    
    return purchases


def log_play_history(user_id, track_id):
    """再生履歴を記録
    
    Args:
        user_id: ユーザーID
        track_id: トラックID
        
    Returns:
        bool: 成功したかどうか
    """
    db = get_db()
    try:
        # 同じ曲が既に履歴にあるかチェック
        existing = query_db(
            "SELECT history_id FROM play_history WHERE user_id = ? AND track_id = ?",
            (user_id, track_id), one=True
        )
        
        if existing:
            # 時刻更新
            db.execute(
                "UPDATE play_history SET played_at = DATETIME('now', 'localtime') WHERE history_id = ?",
                (existing['history_id'],)
            )
        else:
            # 新規作成
            db.execute(
                "INSERT INTO play_history (user_id, track_id, played_at) VALUES (?, ?, DATETIME('now', 'localtime'))",
                (user_id, track_id)
            )
        db.commit()
        return True
    except sqlite3.Error:
        return False
