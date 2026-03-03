import sqlite3
from utils.db import query_db, get_db


def get_cart_items(user_id):
    """カート内のアイテムを取得
    
    Args:
        user_id: ユーザーID
        
    Returns:
        tuple: (cart_items, total)
    """
    cart_items = query_db(
        """
        SELECT c.track_id, t.title, t.price, t.file_path, u.username
        FROM cart c
        JOIN track t ON c.track_id = t.track_id
        JOIN user u ON t.user_id = u.user_id
        WHERE c.user_id = ?
        ORDER BY c.added_at DESC
        """,
        (user_id,)
    )
    
    total = sum(item['price'] for item in cart_items)
    
    return cart_items, total


def add_to_cart(user_id, track_id):
    """カートにアイテムを追加
    
    Args:
        user_id: ユーザーID
        track_id: トラックID
        
    Returns:
        bool: 成功したかどうか
    """
    db = get_db()
    
    # 既にカートに入っているかチェック
    existing = query_db(
        """
        SELECT * FROM cart
        WHERE user_id = ? AND track_id = ?
        """,
        (user_id, track_id),
        one=True
    )
    
    if existing:
        return False
    
    try:
        db.execute(
            """
            INSERT INTO cart (user_id, track_id, added_at)
            VALUES (?, ?, DATETIME('now'))
            """,
            (user_id, track_id)
        )
        db.commit()
        return True
    except sqlite3.Error:
        return False


def remove_from_cart(user_id, track_id):
    """カートからアイテムを削除
    
    Args:
        user_id: ユーザーID
        track_id: トラックID
        
    Returns:
        bool: 成功したかどうか
    """
    db = get_db()
    
    try:
        db.execute(
            """
            DELETE FROM cart
            WHERE user_id = ? AND track_id = ?
            """,
            (user_id, track_id)
        )
        db.commit()
        return True
    except sqlite3.Error:
        return False


def is_track_purchased(user_id, track_id):
    """トラックが購入済みかチェック
    
    Args:
        user_id: ユーザーID
        track_id: トラックID
        
    Returns:
        bool: 購入済みかどうか
    """
    purchase = query_db(
        """
        SELECT * FROM purchase
        WHERE user_id = ? AND track_id = ?
        """,
        (user_id, track_id),
        one=True
    )
    
    return purchase is not None


def _add_purchased_track_to_audio_files(db, user_id, track_id):
    """購入した曲を audio_files に登録し、DAW で使えるようにする"""
    track_row = query_db(
        "SELECT file_path, title FROM track WHERE track_id = ?",
        (track_id,),
        one=True
    )
    if not track_row:
        return
    
    track = dict(track_row)
    if not track.get('file_path'):
        return
    fn = track['file_path'].split('/')[-1] if '/' in track['file_path'] else track['file_path']
    title = (track.get('title') or fn).strip() or 'Purchased'
    try:
        db.execute(
            """INSERT INTO audio_files (user_id, filename, original_filename, file_path, file_type, category, title, price, is_for_sale)
                VALUES (?, ?, ?, ?, 'wav', 'purchased', ?, 0, 0)""",
            (user_id, fn, fn, track['file_path'], title)
        )
    except Exception:
        pass


def process_checkout(user_id, mode='cart', track_id=None):
    """決済処理
    
    Args:
        user_id: ユーザーID
        mode: 'cart' または 'direct'
        track_id: direct購入時のトラックID
        
    Returns:
        tuple: (success, total_price, error_message)
    """
    db = get_db()
    total_price = 0
    
    try:
        with db:
            if mode == 'direct':
                # 今すぐ買う
                track = query_db(
                    """
                    SELECT price FROM track
                    WHERE track_id = ?
                    """,
                    (track_id,),
                    one=True
                )
                
                if not track:
                    return False, 0, '楽曲データの取得に失敗しました。'
                
                # 重複購入チェック
                if is_track_purchased(user_id, track_id):
                    return False, 0, 'すでに購入済みです。'
                
                price = track['price']
                total_price = price
                
                # 決済処理
                db.execute(
                    """
                    INSERT INTO purchase (user_id, track_id, price_at_buy, payment_status, purchased_at, created_at)
                    VALUES (?, ?, ?, 'PAID', DATETIME('now'), DATETIME('now'))
                    """,
                    (user_id, track_id, price)
                )
                db.execute(
                    """
                    INSERT INTO activity_log (user_id, track_id, action_type, created_at)
                    VALUES (?, ?, 'PURCHASE', DATETIME('now'))
                    """,
                    (user_id, track_id)
                )
                _add_purchased_track_to_audio_files(db, user_id, track_id)
                
            else:
                # 通常カート決済
                cart_items = query_db(
                    """
                    SELECT t.track_id, t.price
                    FROM cart c
                    JOIN track t ON c.track_id = t.track_id
                    WHERE c.user_id = ?
                    """,
                    (user_id,)
                )
                
                if not cart_items:
                    return False, 0, 'カートに商品が入っていません。'
                
                for item in cart_items:
                    tid = item['track_id']
                    price = item['price']
                    total_price += price
                    
                    db.execute(
                        """
                        INSERT INTO purchase (user_id, track_id, price_at_buy, payment_status, purchased_at, created_at)
                        VALUES (?, ?, ?, 'PAID', DATETIME('now'), DATETIME('now'))
                        """,
                        (user_id, tid, price)
                    )
                    db.execute(
                        """
                        INSERT INTO activity_log (user_id, track_id, action_type, created_at)
                        VALUES (?, ?, 'PURCHASE', DATETIME('now'))
                        """,
                        (user_id, tid)
                    )
                    _add_purchased_track_to_audio_files(db, user_id, tid)
                
                # カートを空にする
                db.execute(
                    """
                    DELETE FROM cart
                    WHERE user_id = ?
                    """,
                    (user_id,)
                )
        
        return True, total_price, None
        
    except sqlite3.Error as e:
        return False, 0, str(e)
