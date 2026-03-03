from flask import Blueprint, render_template, flash, redirect, url_for
from utils.auth import get_current_user_id
from models.player import get_short_tracks
from models.track import get_all_tracks_with_details

player_bp = Blueprint('player', __name__)


@player_bp.route('/short')
def short():
    """ショート動画表示"""
    user_id = get_current_user_id()
    if not user_id:
        flash('ショート動画を見るにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    tracks = get_short_tracks(user_id)
    
    return render_template(
        'short.html',
        tracks=tracks
    )


@player_bp.route('/music_list')
def music_list():
    """楽曲一覧表示"""
    current_user_id = get_current_user_id()
    tracks = get_all_tracks_with_details(current_user_id)
    
    return render_template(
        'music_list.html',
        tracks=tracks
    )
