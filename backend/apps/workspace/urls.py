from django.urls import path
from . import views
from . import essays
from . import mental_api

urlpatterns = [
    path("essays/", essays.essays),
    path("essays/<int:pk>/", essays.essay_detail),
    path("essays/<int:pk>/retry/", essays.essay_retry),
    path("mental/summary/", mental_api.summary),
    path("mental/sessions/", mental_api.start),
    path("mental/sessions/<int:session_id>/question/", mental_api.question),
    path("mental/sessions/<int:session_id>/answer/", mental_api.answer),
    path("mental/sessions/<int:session_id>/finish/", mental_api.finish),
    path("mental/ranking/", mental_api.ranking),
    path("mental/diagnostic/", mental_api.diagnostic),
    path("workspace/notebooks/", views.notebooks),
    path("workspace/notebooks/<int:item_id>/", views.notebook_detail),
    path("workspace/notebooks/<int:item_id>/questions/", views.notebook_questions),
    path("workspace/flashcards/", views.flashcards),
    path("workspace/flashcards/<int:item_id>/", views.flashcard_detail),
    path("workspace/notes/", views.notes),
    path("workspace/community/", views.community),
    path("workspace/community/<int:item_id>/", views.community_detail),
    path("workspace/ranking/", views.ranking),
    path("workspace/people/", views.people),
    path("workspace/people/<str:username>/", views.people_detail),
    path("workspace/simulations/", views.simulations),
    path("workspace/simulations/<int:item_id>/", views.simulation_detail),
    path("workspace/submissions/", views.submissions),
]
