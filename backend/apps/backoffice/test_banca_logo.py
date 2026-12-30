import io
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image, ImageDraw
from rest_framework.test import APIClient

from apps.concursos.models import Concurso
from apps.questions.models import BancaCatalog, Exam


def picture(size=(300, 200), mark=(200, 20, 290, 60), color="navy", mode="RGB", background="white", kind="PNG"):
    image = Image.new(mode, size, background)
    if mark:
        ImageDraw.Draw(image).rectangle(mark, fill=color)
    output = io.BytesIO()
    image.save(output, kind)
    return SimpleUploadedFile("Meu Logo.png", output.getvalue())


class BancaLogoTests(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        override = override_settings(MEDIA_ROOT=folder.name)
        override.enable()
        self.addCleanup(override.disable)
        self.banca = BancaCatalog.objects.create(name="FGV")
        self.url = f"/api/backoffice/content/bancas/{self.banca.id}/logo/"
        self.client = APIClient()
        self.client.force_authenticate(get_user_model().objects.create_superuser("chefe", "chefe@example.test", "x"))

    def send(self, upload):
        return self.client.post(self.url, {"logo": upload}, format="multipart")

    def test_upload_is_standardized_and_reaches_exams_and_contests(self):
        concurso = Concurso.objects.create(source="manual", external_id="1", title="T", banca=self.banca, editorial_status="published")
        exam = Exam.objects.create(title="P", banca="FGV", year=2025, concurso=concurso)
        self.assertEqual(self.client.get(f"/api/exams/{exam.id}/").data["banca_logo"], "")
        response = self.send(picture())
        self.assertEqual(response.status_code, 200)
        self.banca.refresh_from_db()
        with Image.open(self.banca.logo) as saved:
            self.assertEqual((saved.format, saved.width), ("WEBP", saved.height))
            saved = saved.convert("RGB")
            # WebP com perda: compara com folga pequena.
            for point, expected in (((0, 0), (255, 255, 255)), ((saved.width // 2, saved.height // 2), (0, 0, 128))):
                for got, wanted in zip(saved.getpixel(point), expected):
                    self.assertAlmostEqual(got, wanted, delta=8)
        logo = response.data["logo"]
        self.assertRegex(logo, r"^/media/bancas/\d+-[0-9a-f]{12}\.webp$")
        self.assertEqual(self.client.get(f"/api/exams/{exam.id}/").data["banca_logo"], logo)
        detail = self.client.get(f"/api/concursos/{concurso.id}/").data
        self.assertEqual((detail["banca_logo"], detail["exams"][0]["banca_logo"]), (logo, logo))

    def test_replacing_and_removing_delete_the_old_file(self):
        self.send(picture())
        self.banca.refresh_from_db()
        storage, first = self.banca.logo.storage, self.banca.logo.name
        self.send(picture(color="red"))
        self.banca.refresh_from_db()
        second = self.banca.logo.name
        self.assertNotEqual(first, second)
        self.assertEqual((storage.exists(first), storage.exists(second)), (False, True))
        self.assertEqual(self.client.delete(self.url).data, {"logo": "", "has_logo_file": False})
        self.assertFalse(storage.exists(second))

    def test_invalid_files_are_refused(self):
        invalid = {
            "texto": SimpleUploadedFile("a.png", b"nao e imagem"),
            "svg": SimpleUploadedFile("a.svg", b"<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>"),
            "gif": picture(kind="GIF"),
            "pequena": picture(size=(20, 20), mark=(1, 1, 9, 9)),
            "branca": picture(mark=None),
            "pesada": SimpleUploadedFile("a.png", b"0" * (2 * 1024 * 1024 + 1)),
        }
        for name, upload in invalid.items():
            self.assertEqual(self.send(upload).status_code, 400, name)
        self.banca.refresh_from_db()
        self.assertFalse(self.banca.logo)

    def test_students_cannot_upload(self):
        self.client.force_authenticate(get_user_model().objects.create_user("aluno"))
        self.assertEqual(self.send(picture()).status_code, 403)
