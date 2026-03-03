import sqlite3
from utils.db import query_db, get_db


def get_product_detail(track_id, user_id=None):
    """商品詳細を取得
    
    Args:
        track_id: トラックID
        user_id: 現在のユーザーID（オプション）
        
    Returns:
        dict: 商品詳細情報
    """
    track = query_db(
        """
        SELECT t.*, u.username, u.user_id
        FROM track t
        JOIN user u ON t.user_id = u.user_id
        WHERE t.track_id = ?
        """,
        (track_id,),
        one=True
    )
    
    if not track:
        return None

    track = dict(track)
    track['creator_name'] = track.get('username', '')
    track['creator_id'] = track.get('user_id')
    
    # 購入済みまたは自分の楽曲かチェック
    is_owner_or_purchased = False
    is_in_cart = False
    is_liked = False
    is_following = False
    
    if user_id:
        # オーナーチェック
        if track['user_id'] == user_id:
            is_owner_or_purchased = True
        else:
            # 購入済みチェック
            purchase = query_db(
                """
                SELECT * FROM purchase
                WHERE user_id = ? AND track_id = ?
                """,
                (user_id, track_id),
                one=True
            )
            is_owner_or_purchased = purchase is not None
        
        # カートチェック
        cart_item = query_db(
            """
            SELECT * FROM cart
            WHERE user_id = ? AND track_id = ?
            """,
            (user_id, track_id),
            one=True
        )
        is_in_cart = cart_item is not None
        
        # いいねチェック
        like = query_db(
            """
            SELECT * FROM like
            WHERE user_id = ? AND track_id = ?
            """,
            (user_id, track_id),
            one=True
        )
        is_liked = like is not None
        
        # フォローチェック
        follow = query_db(
            """
            SELECT * FROM follow
            WHERE follower_id = ? AND followee_id = ?
            """,
            (user_id, track['user_id']),
            one=True
        )
        is_following = follow is not None
    
    # コメント取得
    comments = query_db(
        """
        SELECT c.*, u.username
        FROM comment c
        JOIN user u ON c.user_id = u.user_id
        WHERE c.track_id = ?
        ORDER BY c.created_at DESC
        """,
        (track_id,)
    )
    
    return {
        'track': track,
        'is_owner_or_purchased': is_owner_or_purchased,
        'is_in_cart': is_in_cart,
        'is_liked': is_liked,
        'is_following': is_following,
        'comments': comments
    }


def toggle_like(user_id, track_id):
    """いいねのトグル
    
    Args:
        user_id: ユーザーID
        track_id: トラックID
        
    Returns:
        tuple: (action, new_count) action: 'liked' or 'unliked'
    """
    db = get_db()
    
    existing_like = query_db(
        """
        SELECT * FROM like
        WHERE user_id = ? AND track_id = ?
        """,
        (user_id, track_id),
        one=True
    )
    
    if existing_like:
        db.execute(
            """
            DELETE FROM like
            WHERE user_id = ? AND track_id = ?
            """,
            (user_id, track_id)
        )
        action = 'unliked'
    else:
        db.execute(
            """
            INSERT INTO like (user_id, track_id, created_at)
            VALUES (?, ?, DATETIME('now'))
            """,
            (user_id, track_id)
        )
        action = 'liked'
    
    db.commit()
    
    # 新しいいいね数を取得
    count_result = query_db(
        """
        SELECT COUNT(*) AS count
        FROM like
        WHERE track_id = ?
        """,
        (track_id,),
        one=True
    )
    new_count = count_result['count']
    
    return action, new_count
