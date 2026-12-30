from django.conf import settings
from django.db import models


class MentalProgress(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="mental_progress")
    operation = models.CharField(max_length=24)
    level = models.PositiveSmallIntegerField(default=1)
    correct_in_level = models.PositiveSmallIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "operation"], name="mental_unique_progress")]


class MentalSession(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="mental_sessions")
    operation = models.CharField(max_length=24)
    mode = models.CharField(max_length=16)
    level = models.PositiveSmallIntegerField(default=1)
    correct = models.PositiveIntegerField(default=0)
    wrong = models.PositiveIntegerField(default=0)
    streak = models.PositiveIntegerField(default=0)
    best_streak = models.PositiveIntegerField(default=0)
    xp = models.PositiveIntegerField(default=0)
    question = models.JSONField(default=dict, blank=True)
    question_started_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)


class MentalLearnedQuestion(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="mental_learned_questions")
    operation = models.CharField(max_length=24)
    expression = models.CharField(max_length=120)
    question = models.JSONField()
    mastered = models.BooleanField(default=False)
    times_requested = models.PositiveIntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "operation", "expression"], name="mental_unique_learned_question")]


class MentalAttempt(models.Model):
    session = models.ForeignKey(MentalSession, on_delete=models.CASCADE, related_name="attempts")
    operation = models.CharField(max_length=24)
    outcome = models.CharField(max_length=12)
    elapsed_seconds = models.FloatField()
    created_at = models.DateTimeField(auto_now_add=True)


class Notebook(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="study_notebooks")
    title = models.CharField(max_length=120)
    questions = models.ManyToManyField("questions.Question", blank=True, related_name="study_notebooks")
    created_at = models.DateTimeField(auto_now_add=True)


class Flashcard(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="flashcards")
    discipline = models.CharField(max_length=100, blank=True)
    front = models.CharField(max_length=500)
    back = models.TextField()
    next_review_at = models.DateTimeField(null=True, blank=True)
    interval_days = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)


class CommunityPost(models.Model):
    class Kind(models.TextChoices):
        FORUM = "forum", "Fórum"
        FEED = "feed", "Feed"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="community_posts")
    kind = models.CharField(max_length=8, choices=Kind.choices)
    title = models.CharField(max_length=160, blank=True)
    content = models.TextField()
    parent = models.ForeignKey("self", on_delete=models.CASCADE, related_name="replies", null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class SimulationRun(models.Model):
    class Status(models.TextChoices):
        IN_PROGRESS = "in_progress", "Em andamento"
        FINISHED = "finished", "Concluído"
        EXPIRED = "expired", "Expirado"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="simulation_runs")
    answers = models.JSONField(default=list)
    score = models.PositiveSmallIntegerField(default=0)
    total = models.PositiveSmallIntegerField(default=0)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.IN_PROGRESS)
    question_ids = models.JSONField(default=list)
    question_count = models.PositiveSmallIntegerField(default=0)
    time_limit_minutes = models.PositiveSmallIntegerField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    duration_seconds = models.PositiveIntegerField(null=True, blank=True)
    discipline = models.CharField(max_length=100, blank=True, default="")
    banca = models.CharField(max_length=100, blank=True, default="")
    year = models.PositiveSmallIntegerField(null=True, blank=True)
    exam_ids = models.JSONField(default=list)
    # Modo Cebraspe: cada erro anula um acerto. `score` continua sendo só os acertos.
    penalty = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class ExamSubmission(models.Model):
    """Prova que um aluno enviou para virar questão.

    O envio é só a primeira metade: a prova entra na fila do admin como `PENDING` e
    só vira questão depois que alguém converte o conteúdo pelo mesmo pipeline das
    fontes. `rights_confirmed` é obrigatório porque a conversão publica material de
    terceiros — sem a declaração de quem enviou, o material não entra.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pendente"
        REVIEWED = "reviewed", "Revisada"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    title = models.CharField(max_length=160)
    source_url = models.URLField(blank=True)
    file = models.FileField(upload_to="exam_submissions/", blank=True, null=True)
    description = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    rights_confirmed = models.BooleanField(default=False)
    source = models.ForeignKey(
        "questions.QuestionSource",
        on_delete=models.SET_NULL,
        related_name="exam_submissions",
        null=True,
        blank=True,
    )
    converted_run = models.ForeignKey(
        "questions.SearchRun",
        on_delete=models.SET_NULL,
        related_name="exam_submissions",
        null=True,
        blank=True,
    )
    converted_at = models.DateTimeField(null=True, blank=True)
    converted_questions = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def is_converted(self) -> bool:
        return self.converted_run_id is not None


class Essay(models.Model):
    """Discursiva corrigida por IA. A nota é sempre uma estimativa."""

    class Kind(models.TextChoices):
        ESSAY = "redacao", "Redação"
        QUESTION = "discursiva", "Questão discursiva"

    class Status(models.TextChoices):
        PROCESSING = "processing", "Em correção"
        DONE = "done", "Corrigida"
        FAILED = "failed", "Não corrigida"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="essays")
    kind = models.CharField(max_length=12, choices=Kind.choices)
    prompt = models.TextField()
    reference = models.TextField(blank=True)  # Padrão de resposta da banca, se o aluno tiver.
    text = models.TextField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PROCESSING)
    result = models.JSONField(default=dict, blank=True)
    score = models.PositiveSmallIntegerField(null=True, blank=True)
    model = models.CharField(max_length=80, blank=True)
    attempts = models.PositiveSmallIntegerField(default=1)
    started_at = models.DateTimeField()
    # Excluir apaga os textos, mas a linha fica para o crédito usado continuar contando.
    is_deleted = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["user", "started_at"])]


class AiBalance(models.Model):
    """Última leitura do saldo no OpenRouter. Uma linha só."""

    class State(models.TextChoices):
        UNKNOWN = "unknown", "Ainda não verificado"
        OK = "ok", "Saldo suficiente"
        LOW = "low", "Saldo baixo"
        EMPTY = "empty", "Sem saldo"
        REFUSED = "refused", "Chave recusada"

    state = models.CharField(max_length=10, choices=State.choices, default=State.UNKNOWN)
    remaining = models.DecimalField(max_digits=12, decimal_places=4, null=True, blank=True)
    checked_at = models.DateTimeField(null=True, blank=True)
