from flask import Blueprint, render_template, request, flash, redirect, url_for, session
from utils.auth import get_current_user_id
from models.search import search_tracks

search_bp = Blueprint('search', __name__)


@search_bp.route('/search', methods=['GET'])
def search():
    """検索処理"""
    current_user_id = get_current_user_id()
    query = request.args.get('q', '').strip()
    
    if not query:
        flash('検索キーワードを入力してください。', 'warning')
        return redirect(url_for('home.home'))

    search_keyword_history = session.get('search_keyword_history', [])
    if query in search_keyword_history:
        search_keyword_history.remove(query)
    search_keyword_history.insert(0, query)
    session['search_keyword_history'] = search_keyword_history[:10]
    session.modified = True
    
    tracks = search_tracks(query, current_user_id)
    
    return render_template(
        'search_results.html',
        query=query,
        tracks=tracks
    )
