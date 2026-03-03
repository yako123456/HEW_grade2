import os
import uuid
from flask import Blueprint, render_template, flash, redirect, url_for, jsonify, request, current_app
from werkzeug.utils import secure_filename
from utils.auth import get_current_user_id
from models.user import get_liked_tracks, toggle_follow as model_toggle_follow, get_mypage_data, update_user_profile
from utils.db import query_db

user_bp = Blueprint('user', __name__)


ALLOWED_IMAGE_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif'}


def _is_allowed_image(filename):
    if not filename or '.' not in filename:
        return False
    ext = filename.rsplit('.', 1)[1].lower()
    return ext in ALLOWED_IMAGE_EXTENSIONS


def _save_profile_image(upload_file, category):
    if not upload_file or not upload_file.filename:
        return None

    if not _is_allowed_image(upload_file.filename):
        return None

    original_name = secure_filename(upload_file.filename)
    ext = original_name.rsplit('.', 1)[1].lower()
    filename = f"{category}_{uuid.uuid4().hex}.{ext}"

    relative_dir = os.path.join('img', 'users', category)
    absolute_dir = os.path.join(current_app.static_folder, relative_dir)
    os.makedirs(absolute_dir, exist_ok=True)

    absolute_path = os.path.join(absolute_dir, filename)
    upload_file.save(absolute_path)

    return f"{relative_dir.replace('\\', '/')}/{filename}"


@user_bp.route('/good')
def good():
    """いいね一覧表示"""
    user_id = get_current_user_id()
    if not user_id:
        flash('いいね一覧を表示するにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    liked_tracks = get_liked_tracks(user_id)
    
    return render_template(
        'good.html',
        liked_tracks=liked_tracks
    )


@user_bp.route('/mypage', methods=['GET', 'POST'])
def mypage():
    """マイページ表示"""
    user_id = get_current_user_id()
    if not user_id:
        flash('マイページを表示するにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    if request.method == 'POST':
        username = (request.form.get('username') or '').strip()
        icon_file = request.files.get('icon')
        background_file = request.files.get('background')

        if not username:
            flash('ユーザー名を入力してください。', 'error')
            return redirect(url_for('user.mypage'))

        if icon_file and icon_file.filename and not _is_allowed_image(icon_file.filename):
            flash('アイコン画像の形式が不正です。PNG/JPG/JPEG/GIFを選択してください。', 'error')
            return redirect(url_for('user.mypage'))

        if background_file and background_file.filename and not _is_allowed_image(background_file.filename):
            flash('背景画像の形式が不正です。PNG/JPG/JPEG/GIFを選択してください。', 'error')
            return redirect(url_for('user.mypage'))

        icon_path = _save_profile_image(icon_file, 'icons') if icon_file and icon_file.filename else None
        background_path = _save_profile_image(background_file, 'backgrounds') if background_file and background_file.filename else None

        update_user_profile(
            user_id=user_id,
            username=username,
            icon_path=icon_path,
            background_path=background_path
        )
        flash('プロフィールを更新しました。', 'success')
        return redirect(url_for('user.mypage'))

    # マイページ用データ取得
    mypage_data = get_mypage_data(user_id)
    
    return render_template(
        'mypage.html',
        profile=mypage_data['db_profile'],
        my_tracks=mypage_data['my_tracks'],
        liked_tracks=mypage_data['liked_tracks'],
        purchased_tracks=mypage_data['purchased_tracks'],
        following_list=mypage_data['following_list'],
        followers_list=mypage_data['followers_list']
    )


@user_bp.route('/follow/<int:followee_id>')
def follow(followee_id):
    """フォロー/アンフォロー（同期）"""
    follower_id = get_current_user_id()
    if not follower_id:
        flash('フォローするにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    if follower_id == followee_id:
        flash('自分自身をフォローすることはできません。', 'error')
        return redirect(url_for('home.home'))
    
    # フォロー対象のユーザー情報を取得
    followee_user = query_db(
        """
        SELECT username FROM user
        WHERE user_id = ?
        """,
        (followee_id,),
        one=True
    )
    
    if not followee_user:
        flash('フォロー対象のユーザーが見つかりませんでした。', 'error')
        return redirect(url_for('home.home'))
    
    status = model_toggle_follow(follower_id, followee_id)
    
    if status == 'followed':
        flash(f'✨ {followee_user["username"]} さんをフォローしました！', 'success')
    elif status == 'unfollowed':
        flash(f'👤 {followee_user["username"]} さんのフォローを解除しました。', 'info')
    
    return redirect(url_for('home.home'))


@user_bp.route('/toggle_follow/<int:followee_id>', methods=['POST'])
def toggle_follow(followee_id):
    """フォロー/アンフォロー（AJAX）"""
    follower_id = get_current_user_id()
    if not follower_id:
        return jsonify({
            'success': False,
            'message': 'Login required'
        }), 401
    
    if follower_id == followee_id:
        return jsonify({
            'success': False,
            'message': 'Cannot follow yourself'
        }), 400
    
    status = model_toggle_follow(follower_id, followee_id)
    
    if status:
        return jsonify({
            'success': True,
            'status': status
        })
    else:
        return jsonify({
            'success': False,
            'message': 'Error occurred'
        }), 500


@user_bp.route('/followee')
def followee():
    """フォロー中ユーザーの一覧表示"""
    user_id = get_current_user_id()
    if not user_id:
        flash('フォロー中ユーザーを表示するにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    # マイページデータから取得
    mypage_data = get_mypage_data(user_id)
    
    return render_template(
        'follow.html',
        following_list=mypage_data['following_list']
    )


@user_bp.route('/follower')
def follower():
    """フォロワーの一覧表示"""
    user_id = get_current_user_id()
    if not user_id:
        flash('フォロワーを表示するにはログインが必要です。', 'warning')
        return redirect(url_for('auth.login'))
    
    # マイページデータから取得
    mypage_data = get_mypage_data(user_id)
    
    # 各フォロワーに対してフォローバック状態を追加
    followers_list = []
    for follower_user in mypage_data['followers_list']:
        follower_dict = dict(follower_user)
        # 自分がこのフォロワーをフォローしているか確認
        is_following = query_db(
            """SELECT 1 FROM follow 
               WHERE follower_id = ? AND followee_id = ?""",
            (user_id, follower_user['user_id']),
            one=True
        ) is not None
        follower_dict['is_following'] = is_following
        followers_list.append(follower_dict)
    
    return render_template(
        'follower.html',
        followers_list=followers_list
    )
