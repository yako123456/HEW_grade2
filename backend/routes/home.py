from flask import Blueprint, render_template
from utils.auth import get_current_user_id
from models.track import process_tracks_for_home

home_bp = Blueprint('home', __name__)

@home_bp.route('/')
def home():
    current_user_id = get_current_user_id()
    tracks, recommended_users, random_tracks, random_tracks_swiper = process_tracks_for_home(current_user_id)
    print(f"DEBUG: random_tracks_swiper count = {len(random_tracks_swiper)}")
    return render_template(
        'home.html',
        tracks=tracks,
        recommended_users=recommended_users,
        random_tracks=random_tracks,
        random_tracks_swiper=random_tracks_swiper
    )
