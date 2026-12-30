from rest_framework import serializers

from apps.questions.models import Comment, Exam, Question, SimulationTemplate, SupportText
from apps.questions.rich_text import clean_inline, plain_text
from apps.questions.visibility import visible


class ExamSerializer(serializers.ModelSerializer):
    concurso = serializers.SerializerMethodField()
    banca_logo = serializers.SerializerMethodField()

    def get_banca_logo(self, exam):
        return exam.banca_catalog.logo_url if exam.banca_catalog else ""

    def get_concurso(self, exam):
        item = exam.concurso
        if not item or item.editorial_status != "published":
            return None
        return {"id": item.id, "title": item.title, "organization": item.organization, "official_url": item.official_url}
    question_count = serializers.IntegerField(read_only=True)
    pending_question_count = serializers.IntegerField(read_only=True, default=0)
    disciplines = serializers.SerializerMethodField()

    class Meta:
        model = Exam
        fields = [
            "id", "title", "banca", "institution", "role", "year",
            "question_count", "pending_question_count", "disciplines", "concurso", "level", "state", "banca_logo",
        ]

    def get_disciplines(self, exam):
        return list(
            visible(exam.questions.all())
            .order_by("discipline")
            .values_list("discipline", flat=True)
            .distinct()
        )


class SupportTextSerializer(serializers.ModelSerializer):
    class Meta:
        model = SupportText
        fields = ["id", "title", "content", "reference"]


class QuestionSerializer(serializers.ModelSerializer):
    support_text = SupportTextSerializer(read_only=True)
    exam_id = serializers.IntegerField(read_only=True, allow_null=True)
    exam_title = serializers.CharField(source="exam.title", read_only=True, allow_null=True, default="")
    exam_role = serializers.CharField(source="exam.role", read_only=True, allow_null=True, default="")
    exam_institution = serializers.CharField(source="exam.institution", read_only=True, allow_null=True, default="")
    is_favorite = serializers.BooleanField(read_only=True)
    comment_count = serializers.IntegerField(read_only=True)
    latest_answer = serializers.IntegerField(read_only=True, allow_null=True)
    latest_is_correct = serializers.BooleanField(read_only=True, allow_null=True)
    is_marked = serializers.BooleanField(read_only=True)
    review_due = serializers.BooleanField(read_only=True)
    next_review_at = serializers.DateTimeField(read_only=True, allow_null=True)
    # Crédito da fonte: a licença de algumas fontes exige que o aluno veja de onde
    # veio. Vazio quando a fonte não exige atribuição, então a tela não mostra nada.
    attribution = serializers.SerializerMethodField()
    source_url = serializers.CharField(read_only=True, allow_blank=True, default="")

    def get_attribution(self, question):
        source = question.source
        if source is None or not source.requires_attribution:
            return ""
        return source.attribution or source.license_name

    class Meta:
        model = Question
        fields = [
            "id", "exam_id", "exam_title", "exam_role", "exam_institution",
            "discipline", "topic", "banca", "year", "support_text", "statement", "options",
            "is_favorite", "comment_count", "latest_answer", "latest_is_correct",
            "is_marked", "review_due", "next_review_at", "explanation",
            "attribution", "source_url",
        ]


class AnswerSerializer(serializers.Serializer):
    selected_answer = serializers.IntegerField(min_value=0)

    def validate_selected_answer(self, value):
        question = self.context["question"]
        if value >= len(question.options):
            raise serializers.ValidationError("Alternativa inválida.")
        return value


class NoteSerializer(serializers.Serializer):
    content = serializers.CharField(allow_blank=True, max_length=250)


COMMENT_MAX_CHARS = 2000


class CommentSerializer(serializers.ModelSerializer):
    author = serializers.CharField(source="user.get_username", read_only=True)
    is_owner = serializers.SerializerMethodField()

    class Meta:
        model = Comment
        fields = ["id", "author", "content", "created_at", "updated_at", "is_owner"]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_content(self, value):
        value = clean_inline(value).strip()
        visible = len(plain_text(value).strip())
        if not visible:
            raise serializers.ValidationError("Escreva um comentário.")
        if visible > COMMENT_MAX_CHARS:
            raise serializers.ValidationError(f"O comentário deve ter no máximo {COMMENT_MAX_CHARS} caracteres.")
        return value

    def get_is_owner(self, comment):
        request = self.context.get("request")
        return bool(request and request.user == comment.user)


class ReportSerializer(serializers.Serializer):
    description = serializers.CharField(min_length=10, max_length=5000)


class SimulationTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = SimulationTemplate
        fields = [
            "id", "name", "discipline", "exam_ids", "banca", "year",
            "count", "full_exam", "penalty", "true_false", "time_limit_minutes", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_count(self, value):
        if value is None:
            return value
        if not 1 <= value <= 100:
            raise serializers.ValidationError("Quantidade entre 1 e 100 questões.")
        return value
