from django.urls import path
from rest_framework.routers import DefaultRouter

from apps.questions import public, xray
from apps.questions.mistakes import mistakes_view
from apps.questions.views import ExamViewSet, QuestionViewSet, SimulationTemplateViewSet, comment_detail, statistics


router = DefaultRouter()
router.register("questions", QuestionViewSet, basename="questions")
router.register("exams", ExamViewSet, basename="exams")
router.register("simulation-templates", SimulationTemplateViewSet, basename="simulation-templates")

urlpatterns = router.urls + [
    path("comments/<int:comment_id>/", comment_detail, name="comment-detail"),
    path("statistics/", statistics, name="statistics"),
    path("mistakes/", mistakes_view, name="mistakes"),
    path("public/questions/", public.question_list, name="public-questions"),
    path("public/questions/<int:pk>/", public.question_detail, name="public-question"),
    path("public/concursos/<int:pk>/", public.concurso_detail, name="public-concurso"),
    path("public/xray/", xray.xray_list, name="public-xray-list"),
    path("public/xray/<slug:slug>/", xray.xray_detail, name="public-xray"),
    path("public/xray/<slug:slug>/<slug:role>/", xray.xray_detail, name="public-xray-role"),
    path("public/sitemap/", public.sitemap, name="public-sitemap"),
]
