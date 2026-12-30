"""Padroniza o logo de uma banca: WebP leve, quadrado, fundo branco e margens iguais."""
import io
import warnings

from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from PIL import Image, ImageChops, UnidentifiedImageError

MAX_BYTES = 2 * 1024 * 1024
MAX_PIXELS = 16_000_000
MIN_SIDE = 48
SIZE = 256
MARGIN = 0.08
WEBP_QUALITY = 88
FORMATS = ("PNG", "JPEG", "WEBP")
# Diferença mínima para o branco: ignora ruído de compressão do JPEG ao recortar.
WHITE_TOLERANCE = 24


def normalize_logo(upload):
    """Regrava a imagem do zero; nada do arquivo original é publicado."""
    if upload.size > MAX_BYTES:
        raise ValidationError({"logo": "Envie uma imagem de até 2 MB."})
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            image = Image.open(upload, formats=FORMATS)
            if image.width * image.height > MAX_PIXELS:
                raise ValidationError({"logo": "A imagem é grande demais. Use até 4000 × 4000 pixels."})
            image = image.convert("RGBA")
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ValidationError({"logo": "Envie uma imagem PNG, JPG ou WebP válida."}) from None
    if min(image.size) < MIN_SIDE:
        raise ValidationError({"logo": f"A imagem é pequena demais. Use pelo menos {MIN_SIDE} pixels de lado."})

    flat = Image.new("RGB", image.size, "white")
    flat.paste(image, mask=image.getchannel("A"))
    difference = ImageChops.difference(flat, Image.new("RGB", flat.size, "white")).convert("L")
    box = difference.point(lambda value: 255 if value > WHITE_TOLERANCE else 0).getbbox()
    if not box:
        raise ValidationError({"logo": "O logo não aparece sobre fundo branco. Envie uma versão colorida ou escura."})
    mark = flat.crop(box)
    side = round(max(mark.size) / (1 - 2 * MARGIN))
    square = Image.new("RGB", (side, side), "white")
    square.paste(mark, ((side - mark.width) // 2, (side - mark.height) // 2))
    if side > SIZE:
        square = square.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    output = io.BytesIO()
    # WebP costuma ficar bem menor que PNG/JPG e é aceito por todos os navegadores atuais.
    square.save(output, "WEBP", quality=WEBP_QUALITY, method=6)
    return ContentFile(output.getvalue())
