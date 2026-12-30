from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.workspace import ai_balance
from .audit import log as audit_log
from .permissions import Administrator


@api_view(["GET", "POST"])
@permission_classes([Administrator])
def balance(request):
    """GET mostra a última leitura; POST consulta o OpenRouter agora."""
    if not ai_balance.needs_balance():
        return Response({"enabled": False})
    if request.method == "POST":
        try:
            row = ai_balance.check()
        except ai_balance.BalanceUnavailable:
            return Response({"detail": "O OpenRouter não respondeu. Tente de novo em alguns minutos."}, status=502)
        audit_log(request, action="ai_balance.checked", resource_type="ai_balance", resource_id=row.pk, after={"state": row.state})
    else:
        row = ai_balance.current()
    return Response({"enabled": True, "state": row.state, "label": row.get_state_display(), "message": ai_balance.MESSAGES.get(row.state, ("", ""))[1],
                     "remaining": None if row.remaining is None else float(row.remaining), "checked_at": row.checked_at.isoformat() if row.checked_at else None})
