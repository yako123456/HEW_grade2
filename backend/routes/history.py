from flask import Blueprint, render_template, flash, redirect, url_for, jsonify
from utils.auth import get_current_user_id
from models.history import get_play_history, get_purchase_history, log_play_history

history_bp = Blueprint('history', __name__)


@history_bp.route('/play_history')
def play_history():
    """再生履歴表示"""
    user_id = get_current_user_id()
    if not user_id:
        flash('再生履歴を表示するにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    tracks = get_play_history(user_id)
    
    return render_template(
        'play_history.html',
        tracks=tracks
    )


@history_bp.route('/purchase_history')
def purchase_history():
    """購入履歴表示"""
    user_id = get_current_user_id()
    if not user_id:
        flash('購入履歴を表示するにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    purchase_history = get_purchase_history(user_id)
    
    return render_template(
        'purchas_history.html',
        purchase_history=purchase_history
    )


@history_bp.route('/api/log_play/<int:track_id>', methods=['POST'])
def log_play(track_id):
    """再生履歴を記録するAPI"""
    user_id = get_current_user_id()
    if not user_id:
        return jsonify({'success': False, 'message': 'Login required'}), 401
    
    success = log_play_history(user_id, track_id)
    
    if success:
        return jsonify({'success': True})
    else:
        return jsonify({'success': False, 'error': 'Database error'}), 500
