# Login com Google

O botão "Continue com sua conta Google" só aparece quando o servidor tem as credenciais.
Sem elas, `/accounts/google/login/` volta ao login com um aviso.

## 1. Criar as credenciais no Google Cloud

1. Em [console.cloud.google.com](https://console.cloud.google.com/), crie ou escolha um projeto.
2. Na tela de consentimento OAuth, escolha público **Externo**, preencha nome, e-mail de suporte e
   domínio, e **publique** o aplicativo. Em modo de teste, só entram os usuários de teste cadastrados.
3. Em **Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web**, informe o URI
   de redirecionamento autorizado, exatamente assim, com a barra final:
   - Produção: `https://conectadoemconcursos.com/accounts/google/login/callback/`
   - Local: `http://localhost:8000/accounts/google/login/callback/`

## 2. Configurar o servidor

Em `/srv/conectado/config/backend.env` (ou `.env` local), sem versionar:

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

Depois reinicie o Django. Use as variáveis **ou** uma "Social application" no Django Admin, nunca as
duas: com duas configurações, a biblioteca não sabe qual usar.

## Comportamento

- E-mail novo: a conta é criada automaticamente.
- E-mail já cadastrado: o Google é ligado à conta existente, que mantém a senha.
- Conta bloqueada ou e-mail não confirmado pelo Google: o acesso é recusado.
