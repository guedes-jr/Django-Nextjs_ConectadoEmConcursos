from django.urls import path
from . import syllabus_api, today, views

urlpatterns = [
    path("today/", today.today_view, name="study-today"),
    path("study-target/", syllabus_api.study_target, name="study-target"),
    path("concursos/<int:concurso_id>/syllabi/", syllabus_api.concurso_syllabi, name="concurso-syllabi"),
    path("syllabi/<int:pk>/", syllabus_api.syllabus_detail, name="syllabus-detail"),
    path("syllabus-items/<int:pk>/theory/", syllabus_api.item_theory, name="syllabus-item-theory"),
    path("study-plans/", views.plans, name="study-plans-list"),
    path("study-plans/<int:plan_id>/", views.plan_detail, name="study-plan-detail"),
    path("study-plans/<int:plan_id>/blocks/<int:block_id>/", views.block, name="study-block"),
    path("study-plans/<int:plan_id>/blocks/<int:block_id>/sessions/", views.session, name="study-session"),
    path("study-plans/<int:plan_id>/replan/", views.replan, name="study-replan"),
    path("study-alerts/", views.alerts, name="study-alerts"),
    path("study-intervals/", views.intervals, name="study-intervals"),
]
