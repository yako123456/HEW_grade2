from flask import Blueprint, jsonify
from utils.auth import get_current_user_id

notification_bp = Blueprint('notification', __name__)


@notification_bp.route('/api/notifications', methods=['GET'])
def get_notifications():
    """通知一覧を取得（現在はダミー）"""
    user_id = get_current_user_id()
    
    # ログインしていなくても空の配列を返す
    return jsonify({
        'success': True,
        'notifications': []
    })


@notification_bp.route('/api/notifications/read', methods=['POST'])
def mark_notifications_read():
    """通知を既読にする（現在はダミー）"""
    user_id = get_current_user_id()
    
    # ログインしていなくてもエラーを返さない
    return jsonify({'success': True})
