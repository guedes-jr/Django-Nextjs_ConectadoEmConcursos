from datetime import date

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.billing.services import UPGRADE_HINT, capabilities_for
from apps.concursos.models import Syllabus, SyllabusItem

from .models import StudyTarget, SyllabusTheory
from .syllabus_progress import syllabus_items


def published_syllabi():
    return Syllabus.objects.filter(is_published=True, concurso__editorial_status="published").select_related("concurso")


def current_target(user):
    return StudyTarget.objects.filter(user=user, syllabus__in=published_syllabi()).select_related("syllabus__concurso").first()


def target_payload(target):
    if not target:
        return None
    syllabus = target.syllabus
    days = (target.exam_date - timezone.localdate()).days if target.exam_date else None
    return {"syllabus": syllabus.id, "concurso": syllabus.concurso_id, "title": syllabus.concurso.title, "role": syllabus.role,
            "exam_date": target.exam_date.isoformat() if target.exam_date else None,
            "days_left": days if days is not None and days >= 0 else None}


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def concurso_syllabi(request, concurso_id):
    rows = published_syllabi().filter(concurso_id=concurso_id).prefetch_related("items")
    return Response([{"id": row.id, "role": row.role, "items": len(row.items.all()),
                      "disciplines": len({item.discipline for item in row.items.all()})} for row in rows])


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def syllabus_detail(request, pk):
    syllabus = get_object_or_404(published_syllabi(), pk=pk)
    allowed = capabilities_for(request.user)["syllabus_progress"]
    target = current_target(request.user)
    return Response({"id": syllabus.id, "role": syllabus.role, "concurso": {"id": syllabus.concurso_id, "title": syllabus.concurso.title},
                     "progress_enabled": allowed, "target": target_payload(target) if target and target.syllabus_id == syllabus.id else None,
                     "items": syllabus_items(syllabus, request.user, with_progress=allowed)})


@api_view(["PUT"])
@permission_classes([IsAuthenticated])
def item_theory(request, pk):
    item = get_object_or_404(SyllabusItem, pk=pk, syllabus__in=published_syllabi())
    if not capabilities_for(request.user)["syllabus_progress"]:
        return Response({"detail": f"O progresso no edital faz parte dos planos pagos. {UPGRADE_HINT}", "code": "plan_limit"}, status=403)
    if not isinstance(request.data.get("done"), bool):
        return Response({"done": "Informe verdadeiro ou falso."}, status=400)
    if request.data["done"]:
        SyllabusTheory.objects.get_or_create(user=request.user, item=item)
    else:
        SyllabusTheory.objects.filter(user=request.user, item=item).delete()
    return Response({"id": item.id, "theory_done": request.data["done"]})


@api_view(["GET", "PUT", "DELETE"])
@permission_classes([IsAuthenticated])
def study_target(request):
    if request.method == "DELETE":
        StudyTarget.objects.filter(user=request.user).delete()
        return Response(status=204)
    if request.method == "PUT":
        value = str(request.data.get("syllabus", ""))
        syllabus = published_syllabi().filter(pk=int(value)).first() if value.isdecimal() else None
        if not syllabus:
            return Response({"syllabus": "Escolha um edital disponível."}, status=400)
        exam_date = request.data.get("exam_date") or None
        if exam_date:
            try:
                exam_date = date.fromisoformat(exam_date)
                if exam_date < timezone.localdate():
                    raise ValueError
            except (TypeError, ValueError):
                return Response({"exam_date": "Informe uma data futura válida."}, status=400)
        StudyTarget.objects.update_or_create(user=request.user, defaults={"syllabus": syllabus, "exam_date": exam_date})
    return Response(target_payload(current_target(request.user)))
