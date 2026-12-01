import random
import math
from decimal import Decimal


# ─── XP por velocidade de resposta ──────────────────────────────────────────
def calcular_xp(tempo_segundos: float, correto: bool, modo: str) -> int:
    if not correto:
        return 0
    base = {'tranquilo': 10, 'velocidade': 20, 'brutal': 30}.get(modo, 20)
    if tempo_segundos <= 1.8:
        bonus = 15
    elif tempo_segundos <= 3.0:
        bonus = 10
    elif tempo_segundos <= 4.5:
        bonus = 5
    else:
        bonus = 0
    return base + bonus


# ─── Gerador de cálculos didáticos por modalidade e nível ─────────────────────
def gerar_questao(operacao: str, nivel: int) -> dict:
    nivel = max(1, min(100, nivel))

    if nivel >= 61 and operacao in {'soma', 'subtracao', 'multiplicacao', 'divisao'}:
        return _gerar_decimal(operacao, nivel)

    if operacao == 'soma':
        return _gerar_soma(nivel)
    elif operacao == 'subtracao':
        return _gerar_subtracao(nivel)
    elif operacao == 'multiplicacao':
        return _gerar_multiplicacao(nivel)
    elif operacao == 'divisao':
        return _gerar_divisao(nivel)
    elif operacao == 'tabuada':
        return _gerar_tabuada_treino(nivel)
    elif operacao == 'tabuada_inversa':
        return _gerar_tabuada_inversa(nivel)
    elif operacao == 'duelo':
        return _gerar_duelo_rapido()
    else:
        # Sobrevivência: mistura todas incluindo tabuadas
        ops = ['soma', 'subtracao', 'multiplicacao', 'divisao', 'tabuada']
        return gerar_questao(random.choice(ops), nivel)


def _faixa(nivel: int, escala: float = 1.0) -> tuple[int, int]:
    base = max(9, int(nivel * escala / 3))
    return (1, base)


def _gerar_decimal(operacao: str, nivel: int) -> dict:
    """Use valores decimais exatos; a dificuldade cresce até o nível 100."""
    casas = 1 if nivel <= 80 else 2
    escala = 10 ** casas
    limite = 20 + (nivel - 60) * 20
    a = Decimal(random.randint(10, limite * escala)) / escala
    b = Decimal(random.randint(1, max(2, limite // 4) * escala)) / escala
    if operacao == 'soma':
        resposta, sinal = a + b, '+'
    elif operacao == 'subtracao':
        a, b = max(a, b), min(a, b)
        resposta, sinal = a - b, '−'
    elif operacao == 'multiplicacao':
        a = Decimal(random.randint(10, 100 + nivel * 7)) / 10
        b = Decimal(random.randint(2, 20 + nivel)) / 10
        resposta, sinal = a * b, '×'
    else:
        b = Decimal(random.randint(2, 9))
        resposta = Decimal(random.randint(10, limite * escala)) / escala
        a, sinal = b * resposta, '÷'
    def formatar(valor):
        return format(valor, 'f').replace('.', ',')
    expressao = f'{formatar(a)} {sinal} {formatar(b)}'
    resultado = formatar(resposta)
    dicas = {'soma': 'Alinhe as casas decimais antes de somar.',
             'subtracao': 'Alinhe as casas decimais antes de subtrair.',
             'multiplicacao': 'Multiplique e conte as casas decimais dos fatores.',
             'divisao': 'Confira o resultado multiplicando pelo divisor.'}
    return {'expressao': expressao, 'resposta': format(resposta, 'f'), 'operacao': operacao,
            'nivel': nivel, 'dica': dicas[operacao],
            'passos': {'resultado': f'{expressao} = {resultado}'}}


# ─── Modos Especializados de Tabuada ─────────────────────────────────────────
def _gerar_tabuada_treino(nivel: int) -> dict:
    """Treino focado em dominar de 1 a 12 com padrões de memória e macetes."""
    if nivel <= 15:
        # Tabuadas fundamentais: 2, 3, 4, 5, 10
        base_tabuadas = [2, 3, 4, 5, 10]
        a = random.choice(base_tabuadas)
        b = random.randint(1, 10)
    elif nivel <= 45:
        # Tabuadas intermediárias com pegadinhas: 6, 7, 8, 9
        base_tabuadas = [6, 7, 8, 9]
        a = random.choice(base_tabuadas)
        b = random.randint(2, 10)
    elif nivel <= 75:
        # Tabuadas de 6 a 12 completas
        a = random.randint(6, 12)
        b = random.randint(3, 12)
    else:
        # Mestrado da tabuada avançada: até 19 x 9
        a = random.randint(11, 19)
        b = random.randint(2, 9)

    resposta = a * b
    expressao = f"{a} × {b}"
    explicacao = _macete_tabuada(a, b)

    return {
        'expressao': expressao,
        'resposta': resposta,
        'operacao': 'tabuada',
        'nivel': nivel,
        'explicacao': explicacao,
        'passos': _passos_multiplicacao(a, b),
        'dica': f"Foco na tabuada do {a}: use dobra ou decomposição rápida!",
    }


def _gerar_tabuada_inversa(nivel: int) -> dict:
    """Preenchimento de lacuna para fixação profunda: ex: 7 × ? = 56"""
    if nivel <= 30:
        a = random.randint(2, 9)
        b = random.randint(2, 9)
    else:
        a = random.randint(4, 12)
        b = random.randint(3, 12)

    produto = a * b
    # Pergunta qual o número que falta para dar o produto
    resposta = b
    expressao = f"{a} × [ ? ] = {produto}"
    explicacao = (
        f"💡 <b>Pense na relação inversa (Divisão):</b><br>"
        f"Quantas vezes o <b>{a}</b> cabe em <b>{produto}</b>?<br>"
        f"<b>{produto} ÷ {a} = {b}</b>, logo <b>{a} × {b} = {produto}</b>!"
    )

    return {
        'expressao': expressao,
        'resposta': resposta,
        'operacao': 'tabuada_inversa',
        'nivel': nivel,
        'explicacao': explicacao,
        'passos': {
            'passo1_titulo': 'Use a operação inversa',
            'passo1_texto': f'Divida o resultado {produto} pelo número conhecido {a}:',
            'passo1_exemplo': f'{produto} ÷ {a} = {b}',
            'passo2_titulo': 'Confira o padrão',
            'passo2_texto': f'Quando falta um fator na multiplicação, a divisão revela o valor: {a} × {b} = {produto}.',
        },
        'dica': f"Qual número multiplicado por {a} resulta em {produto}?",
    }


def _gerar_duelo_rapido() -> dict:
    """Gera cálculos de reflexo puro para os modos multiplayer X1 e X3."""
    tipo = random.choice(['tabuada', 'soma', 'subtracao', 'divisao'])
    if tipo == 'tabuada':
        a = random.randint(3, 9)
        b = random.randint(3, 9)
        return {
            'expressao': f"{a} × {b}",
            'resposta': a * b,
            'operacao': 'duelo',
            'nivel': 1,
            'explicacao': f"{a} × {b} = {a * b}",
            'dica': "Agilidade pura!",
        }
    elif tipo == 'soma':
        a = random.randint(12, 88)
        b = random.randint(11, 79)
        return {
            'expressao': f"{a} + {b}",
            'resposta': a + b,
            'operacao': 'duelo',
            'nivel': 1,
            'explicacao': f"{a} + {b} = {a + b}",
            'dica': "Some dezenas primeiro!",
        }
    elif tipo == 'subtracao':
        a = random.randint(30, 99)
        b = random.randint(12, a - 5)
        return {
            'expressao': f"{a} − {b}",
            'resposta': a - b,
            'operacao': 'duelo',
            'nivel': 1,
            'explicacao': f"{a} − {b} = {a - b}",
            'dica': "Quanto falta para chegar lá?",
        }
    else:
        d = random.randint(2, 9)
        q = random.randint(2, 9)
        return {
            'expressao': f"{d * q} ÷ {d}",
            'resposta': q,
            'operacao': 'duelo',
            'nivel': 1,
            'explicacao': f"{d * q} ÷ {d} = {q}",
            'dica': "Inverso da tabuada!",
        }


def _gerar_soma(nivel: int) -> dict:
    mn, mx = _faixa(nivel, escala=10)
    a = random.randint(mn, mx)
    b = random.randint(mn, mx)
    resposta = a + b
    expressao = f"{a} + {b}"

    if nivel <= 20:
        explicacao = _explicar_soma_simples(a, b)
    elif nivel <= 60:
        explicacao = _explicar_soma_grupos(a, b)
    else:
        explicacao = _explicar_soma_avancada(a, b)

    return {
        'expressao': expressao,
        'resposta': resposta,
        'operacao': 'soma',
        'nivel': nivel,
        'explicacao': explicacao,
        'passos': _passos_soma(a, b, nivel),
        'dica': "Some as dezenas primeiro, depois acerte as unidades",
    }


def _gerar_subtracao(nivel: int) -> dict:
    mn, mx = _faixa(nivel, escala=10)
    a = random.randint(mn + 1, mx)
    b = random.randint(mn, a - 1)
    resposta = a - b
    expressao = f"{a} − {b}"

    if nivel <= 20:
        explicacao = _explicar_sub_simples(a, b)
    elif nivel <= 60:
        explicacao = _explicar_sub_complemento(a, b)
    else:
        explicacao = _explicar_sub_avancada(a, b)

    return {
        'expressao': expressao,
        'resposta': resposta,
        'operacao': 'subtracao',
        'nivel': nivel,
        'explicacao': explicacao,
        'passos': _passos_subtracao(a, b, nivel),
        'dica': "Pense como troco: quanto falta de B até A?",
    }


def _gerar_multiplicacao(nivel: int) -> dict:
    if nivel <= 10:
        a = random.randint(2, 9)
        b = random.randint(2, 9)
    elif nivel <= 30:
        a = random.randint(2, 12)
        b = random.randint(2, 12)
    elif nivel <= 60:
        a = random.randint(10, 25)
        b = random.randint(2, 15)
    else:
        a = random.randint(10, 50)
        b = random.randint(10, 30)

    resposta = a * b
    expressao = f"{a} × {b}"

    if nivel <= 20:
        explicacao = _explicar_mult_tabuada(a, b)
    elif nivel <= 50:
        explicacao = _explicar_mult_distributiva(a, b)
    else:
        explicacao = _explicar_mult_avancada(a, b)

    return {
        'expressao': expressao,
        'resposta': resposta,
        'operacao': 'multiplicacao',
        'nivel': nivel,
        'explicacao': explicacao,
        'passos': _passos_multiplicacao(a, b),
        'dica': "Quebre em partes fáceis: ex: 14×6 = (10×6) + (4×6)",
    }


def _gerar_divisao(nivel: int) -> dict:
    if nivel <= 15:
        divisor = random.randint(2, 9)
        quociente = random.randint(2, 9)
    elif nivel <= 40:
        divisor = random.randint(2, 12)
        quociente = random.randint(5, 20)
    elif nivel <= 70:
        divisor = random.randint(5, 25)
        quociente = random.randint(10, 50)
    else:
        divisor = random.randint(10, 50)
        quociente = random.randint(20, 100)

    dividendo = divisor * quociente
    resposta = quociente
    expressao = f"{dividendo} ÷ {divisor}"
    explicacao = _explicar_divisao(dividendo, divisor, quociente, nivel)

    return {
        'expressao': expressao,
        'resposta': resposta,
        'operacao': 'divisao',
        'nivel': nivel,
        'explicacao': explicacao,
        'passos': _passos_divisao(dividendo, divisor, quociente),
        'dica': f"Pense: {divisor} multiplicado por quanto dá {dividendo}?",
    }


# ─── Explicações e Macetes Didáticos de Tabuada ──────────────────────────────
def _macete_tabuada(a: int, b: int) -> str:
    # Macetes práticos para concurseiros
    if a == 9 or b == 9:
        outro = b if a == 9 else a
        return (
            f"💡 <b>Truque Supremo do 9 (Multiplica por 10 e subtrai ele mesmo):</b><br>"
            f"<b>{outro} × 9</b> = ({outro} × 10) − {outro}<br>"
            f"= <b>{outro * 10}</b> − <b>{outro}</b> = <b>{a * b}</b>!"
        )
    elif a == 5 or b == 5:
        outro = b if a == 5 else a
        return (
            f"💡 <b>Truque do 5 (Metade de 10):</b><br>"
            f"Multiplique por 10 e pegue a metade:<br>"
            f"<b>{outro} × 10 = {outro * 10}</b> → Metade: <b>{(outro * 10) // 2}</b>!"
        )
    elif a == 4 or b == 4:
        outro = b if a == 4 else a
        return (
            f"💡 <b>Truque do 4 (Dobrar o dobro):</b><br>"
            f"O dobro de <b>{outro}</b> é <b>{outro * 2}</b>.<br>"
            f"O dobro de <b>{outro * 2}</b> é <b>{a * b}</b>!"
        )
    elif a == 8 or b == 8:
        outro = b if a == 8 else a
        return (
            f"💡 <b>Truque do 8 (Dobrar 3 vezes):</b><br>"
            f"1º dobro: <b>{outro * 2}</b> → 2º dobro: <b>{outro * 4}</b> → 3º dobro: <b>{outro * 8}</b>!"
        )
    elif a == 11 and b < 10:
        return f"💡 <b>Truque do 11 com 1 dígito:</b> Basta duplicar o número! {b} → <b>{b}{b}</b> ({a * b})."
    else:
        return (
            f"💡 <b>Decomposição Rápida:</b><br>"
            f"<b>{a} × {b}</b> = {a} somado {b} vezes.<br>"
            f"Pense: <b>{a} × {(b // 2) * 2}</b> + <b>{a * (b % 2)}</b> = <b>{a * b}</b>."
        )


def _explicar_soma_simples(a: int, b: int) -> str:
    return (
        f"💡 <b>Raciocínio mental:</b><br>"
        f"Comece pelo maior número e some o menor.<br>"
        f"<b>{max(a,b)}</b> + {min(a,b)} = <b>{a + b}</b>."
    )


def _explicar_soma_grupos(a: int, b: int) -> str:
    a_dez, a_un = divmod(a, 10)
    b_dez, b_un = divmod(b, 10)
    return (
        f"💡 <b>Estratégia das Dezenas:</b><br>"
        f"Dezenas: {a_dez*10} + {b_dez*10} = <b>{(a_dez+b_dez)*10}</b><br>"
        f"Unidades: {a_un} + {b_un} = <b>{a_un + b_un}</b><br>"
        f"Total: {(a_dez+b_dez)*10} + {a_un + b_un} = <b>{a + b}</b>."
    )


def _explicar_soma_avancada(a: int, b: int) -> str:
    b_round = math.ceil(b / 10) * 10
    diff = b_round - b
    return (
        f"💡 <b>Truque do Arredondamento:</b><br>"
        f"Arredonde <b>{b}</b> para <b>{b_round}</b> (+{diff})<br>"
        f"{a} + {b_round} = <b>{a + b_round}</b><br>"
        f"Subtraia a folga {diff}: {a + b_round} − {diff} = <b>{a + b}</b>!"
    )


def _explicar_sub_simples(a: int, b: int) -> str:
    return (
        f"💡 <b>Raciocínio mental:</b><br>"
        f"Pense: quanto falta de <b>{b}</b> para alcançar <b>{a}</b>?<br>"
        f"Faltam <b>{a - b}</b>."
    )


def _explicar_sub_complemento(a: int, b: int) -> str:
    prox_dez = math.ceil(b / 10) * 10
    p1 = prox_dez - b
    p2 = a - prox_dez
    return (
        f"💡 <b>Estratégia dos Degraus:</b><br>"
        f"De <b>{b}</b> até a dezena <b>{prox_dez}</b>: faltam <b>{p1}</b><br>"
        f"De <b>{prox_dez}</b> até <b>{a}</b>: somamos <b>{p2}</b><br>"
        f"Total: {p1} + {p2} = <b>{a - b}</b>."
    )


def _explicar_sub_avancada(a: int, b: int) -> str:
    b_round = math.ceil(b / 10) * 10
    diff = b_round - b
    return (
        f"💡 <b>Truque do Arredondamento:</b><br>"
        f"{a} − <b>{b_round}</b> = <b>{a - b_round}</b><br>"
        f"Como tirou {diff} a mais, devolva: {a - b_round} + {diff} = <b>{a - b}</b>!"
    )


def _explicar_mult_tabuada(a: int, b: int) -> str:
    return _macete_tabuada(a, b)


def _explicar_mult_distributiva(a: int, b: int) -> str:
    a_dez, a_un = divmod(a, 10)
    return (
        f"💡 <b>Propriedade Distributiva:</b><br>"
        f"<b>{a} × {b}</b> = ({a_dez*10} + {a_un}) × {b}<br>"
        f"= ({a_dez*10} × {b}) + ({a_un} × {b})<br>"
        f"= <b>{a_dez*10*b}</b> + <b>{a_un*b}</b> = <b>{a*b}</b>."
    )


def _explicar_mult_avancada(a: int, b: int) -> str:
    a_dez, a_un = divmod(a, 10)
    b_dez, b_un = divmod(b, 10)
    return (
        f"💡 <b>Multiplicação Cruzada (Grade Mental):</b><br>"
        f"{a} × {b} = ({a_dez*10} + {a_un}) × ({b_dez*10} + {b_un})<br>"
        f"Cruzamento: {a_dez*10*b_dez*10} + {a_dez*10*b_un} + {a_un*b_dez*10} + {a_un*b_un}<br>"
        f"= <b>{a*b}</b>."
    )


def _explicar_divisao(dividendo: int, divisor: int, quociente: int, nivel: int) -> str:
    return (
        f"💡 <b>Pense na Multiplicação Inversa:</b><br>"
        f"<b>{divisor} × ? = {dividendo}</b><br>"
        f"Como {divisor} × {quociente} = <b>{dividendo}</b>, a resposta é <b>{quociente}</b>!"
    )


def avaliar_resposta(resposta_usuario: str, questao: dict, tempo: float, modo: str) -> dict:
    try:
        resp_int = int(str(resposta_usuario).strip())
    except (ValueError, TypeError):
        resp_int = None

    correto = resp_int == questao['resposta']
    xp = calcular_xp(tempo, correto, modo)

    if tempo <= 1.8:
        velocidade_label = "⚡ Rápido"
    elif tempo <= 3.5:
        velocidade_label = "✅ Ágil"
    else:
        velocidade_label = "🐢 Normal"

    return {
        'correto': correto,
        'resposta_correta': questao['resposta'],
        'xp_ganho': xp,
        'velocidade_label': velocidade_label,
        'explicacao': questao.get('explicacao', ''),
        'passos': questao.get('passos', {}),
        'dica': questao.get('dica', ''),
        'expressao': questao.get('expressao', ''),
    }


def _passos_soma(a: int, b: int, nivel: int) -> dict:
    if a < 10 and b < 10:
        maior, menor = max(a, b), min(a, b)
        return {
            'passo1_titulo': 'Comece pelo maior número',
            'passo1_texto': f'Parta de {maior} e avance mais {menor} unidades:',
            'passo1_exemplo': f'{maior} + {menor} = {a + b}',
            'passo2_titulo': 'Aprenda o padrão',
            'passo2_texto': 'Começar pelo número maior reduz os passos mentais e evita erros.',
        }
    a_dez, a_un = divmod(a, 10)
    b_dez, b_un = divmod(b, 10)
    soma_dez = (a_dez + b_dez) * 10
    soma_un = a_un + b_un
    return {
        'passo1_titulo': 'Separe dezenas e unidades',
        'passo1_texto': f'Some primeiro as dezenas ({a_dez*10} + {b_dez*10} = {soma_dez}) e depois as unidades ({a_un} + {b_un} = {soma_un}):',
        'passo1_exemplo': f'{soma_dez} + {soma_un} = {a + b}',
        'passo2_titulo': 'Aprenda o padrão',
        'passo2_texto': 'Quebrar em números redondos facilita somar de cabeça sem precisar de papel.',
    }


def _passos_subtracao(a: int, b: int, nivel: int) -> dict:
    if a - b <= 10 or b < 10:
        return {
            'passo1_titulo': 'Pense na distância (troco)',
            'passo1_texto': f'Pergunte: quanto falta para sair de {b} e chegar até {a}?',
            'passo1_exemplo': f'{b} + {a - b} = {a}',
            'passo2_titulo': 'Aprenda o padrão',
            'passo2_texto': 'Contar quanto falta para alcançar o número maior é mais rápido do que diminuir.',
        }
    prox_dez = math.ceil(b / 10) * 10
    if prox_dez < a:
        p1 = prox_dez - b
        p2 = a - prox_dez
        return {
            'passo1_titulo': 'Suba até a próxima dezena',
            'passo1_texto': f'De {b} até {prox_dez} faltam {p1}. Depois, de {prox_dez} até {a} faltam {p2}:',
            'passo1_exemplo': f'{p1} + {p2} = {a - b}',
            'passo2_titulo': 'Aprenda o padrão',
            'passo2_texto': 'Usar uma dezena redonda como ponte divide uma conta grande em duas pequenas.',
        }
    return {
        'passo1_titulo': 'Decomponha a subtração',
        'passo1_texto': f'Subtraia a dezena e depois a unidade:',
        'passo1_exemplo': f'{a} − {b} = {a - b}',
        'passo2_titulo': 'Aprenda o padrão',
        'passo2_texto': 'Confira somando o resultado com o número subtraído para ter certeza.',
    }


def _passos_multiplicacao(a: int, b: int) -> dict:
    if a == 2 or b == 2:
        outro = b if a == 2 else a
        return {
            'passo1_titulo': 'Entenda a multiplicação',
            'passo1_texto': f'Multiplicar {outro} por 2 significa somar o número {outro} duas vezes:',
            'passo1_exemplo': f'{outro} + {outro} = {a * b}',
            'passo2_titulo': 'Aprenda o padrão',
            'passo2_texto': 'Sempre que multiplicamos por 2, podemos dobrar o número.',
        }
    if a == 9 or b == 9:
        outro = b if a == 9 else a
        return {
            'passo1_titulo': 'Use a base 10',
            'passo1_texto': f'Multiplique {outro} por 10 e depois subtraia {outro} uma vez:',
            'passo1_exemplo': f'{outro * 10} − {outro} = {a * b}',
            'passo2_titulo': 'Aprenda o padrão',
            'passo2_texto': 'Multiplicar por 9 é sempre 1 vez menos do que multiplicar por 10.',
        }
    if a == 5 or b == 5:
        outro = b if a == 5 else a
        return {
            'passo1_titulo': 'Multiplique por 10 e divida',
            'passo1_texto': f'Faça {outro} × 10 = {outro * 10} e pegue a metade:',
            'passo1_exemplo': f'{outro * 10} ÷ 2 = {a * b}',
            'passo2_titulo': 'Aprenda o padrão',
            'passo2_texto': 'Como 5 é metade de 10, multiplicar por 5 equivale a multiplicar por 10 e dividir por 2.',
        }
    if a == 4 or b == 4:
        outro = b if a == 4 else a
        return {
            'passo1_titulo': 'Dobre duas vezes',
            'passo1_texto': f'O dobro de {outro} é {outro * 2}. Agora dobre {outro * 2} novamente:',
            'passo1_exemplo': f'{outro * 2} + {outro * 2} = {a * b}',
            'passo2_titulo': 'Aprenda o padrão',
            'passo2_texto': 'Multiplicar por 4 é o mesmo que dobrar o número duas vezes seguidas.',
        }
    if a >= 10 or b >= 10:
        maior, menor = (a, b) if a >= b else (b, a)
        dez, un = divmod(maior, 10)
        return {
            'passo1_titulo': 'Quebre em dezena e unidade',
            'passo1_texto': f'Multiplique separado: ({dez*10} × {menor} = {dez*10*menor}) e ({un} × {menor} = {un*menor}):',
            'passo1_exemplo': f'{dez*10*menor} + {un*menor} = {a * b}',
            'passo2_titulo': 'Aprenda o padrão',
            'passo2_texto': 'A propriedade distributiva transforma multiplicações difíceis em contas simples.',
        }
    parte = b - 1
    return {
        'passo1_titulo': 'Use uma conta mais fácil',
        'passo1_texto': f'Se você sabe quanto é {a} × {parte} = {a * parte}, basta somar mais {a}:',
        'passo1_exemplo': f'{a * parte} + {a} = {a * b}',
        'passo2_titulo': 'Aprenda o padrão',
        'passo2_texto': f'Multiplicar {a} por {b} significa somar o {a} exatamente {b} vezes.',
    }


def _passos_divisao(dividendo: int, divisor: int, quociente: int) -> dict:
    return {
        'passo1_titulo': 'Transforme em multiplicação',
        'passo1_texto': f'Pergunte: qual número multiplicado por {divisor} dá {dividendo}?',
        'passo1_exemplo': f'{divisor} × {quociente} = {dividendo}',
        'passo2_titulo': 'Aprenda o padrão',
        'passo2_texto': 'Toda divisão exata é o caminho inverso da tabuada.',
    }

