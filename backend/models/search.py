from utils.db import query_db


def search_tracks(query, current_user_id=None):
    """トラック検索
    
    Args:
        query: 検索キーワード
        current_user_id: 現在のユーザーID（オプション）
        
    Returns:
        list: 検索結果のトラックリスト
    """
    search_pattern = f"%{query}%"
    
    tracks = query_db(
        """
        SELECT t.*, u.username
        FROM track t
        JOIN user u ON t.user_id = u.user_id
        WHERE t.title LIKE ? OR t.description LIKE ? OR u.username LIKE ?
        ORDER BY t.created_at DESC
        """,
        (search_pattern, search_pattern, search_pattern)
    )
    
    return tracks
