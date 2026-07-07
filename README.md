# 🎭 Smart Impersonate

Extensão para [SillyTavern](https://github.com/SillyTavern/SillyTavern) que permite **personificar-se** (fazer a IA escrever como se fosse você) usando **connection profiles dedicados** e **prompts customizáveis** — sem depender do comportamento do modelo do bot.

## Por quê?

O botão nativo de "Impersonate" do SillyTavern usa o mesmo modelo, preset e configurações usados no roleplay — que geralmente são orientados para o NÃO falar pelo usuário. O resultado é responses genéricas ou que "quebram" a persona.

A **Smart Impersonate** resolve isso permitindo:
- Usar um **modelo diferente** (via connection profiles) para a persona do usuário
- Prompts específicos para o usuário (1ª / 2ª / 3ª pessoa)
- Overrides de sampling (temperatura, top_p, repetition penalty) separados do roleplay

## Instalação

### via Git URL (recomendado)
```
Git URL: https://github.com/MegaRazy/smart-impersonate.git
Branch: main
Path: public/scripts/extensions/third-party/smart-impersonate/
```

### Manual
Copie a pasta `smart-impersonate/` para:
```
<SillyTavern>/public/scripts/extensions/third-party/smart-impersonate/
```

Reinicie o SillyTavern.

## Requisitos

- SillyTavern **1.18.0** ou superior (para usar `/profile-genstream`)
- Pelo menos um **Connection Profile** configurado em API Connections → Profiles

## Uso

### Fluxo principal (Menu de Contexto)

1. Escreva uma mensagem como o usuário no chat
2. Clique direito na sua mensagem
3. No submenu "🎭 Personificar com →", escolha um perfil
4. A IA gera uma resposta **como se fosse você**, usando o profile selecionado

### Slash Commands

| Comando | Descrição |
|---------|-----------|
| `/si-impersonate [profile] [mode]` | Personifica usando um profile; opcionalmente define o modo (first/second/third) |
| `/si-profile-list` | Lista todos os profiles de impersonation |
| `/si-profile-create <nome>` | Cria um novo profile rápido |
| `/si-profile-delete <id>` | Exclui um profile |

### Atalho de Teclado

Configurável nas settings. Padrão sugerido: `Ctrl+Shift+I` (ou `Cmd+Shift+I` no Mac).

## Settings

Abra o painel de Extensions → "Smart Impersonate" para configurar:

### Profiles

Cada profile define:
- **Nome**: identificação visual (ex: "Douglas Casual", "Douglas Shippy")
- **Connection Profile ST**: nome do profile nativo do SillyTavern a usar
- **Modo de Prompt**: 1ª, 2ª ou 3ª pessoa
- **Prompts customizados**: um por modo, com suporte a `{{user}}`, `{{char}}`, `{{last_user_message}}`
- **Sampling Override**: temperatura, top_p, repetition penalty (opcional)

### Prompts Recomendados

#### 1ª Pessoa (eu) — Estilo narrativo
```
Continue a história na voz de {{user}}. Escreva a próxima ação de {{user}} em primeira pessoa, mantendo a personalidade e o estilo de {{user}}. Não fale como {{char}}. Apenas como {{user}} faria, agindo no mundo do roleplay com {{char}}.
```

#### 2ª Pessoa (você) — Clássico roleplay
```
Você é {{user}}. Escreva a próxima mensagem de {{user}} falando COM {{char}}. Mantenha a personalidade e a perspectiva do usuário. Fale DIRETAMENTE para {{char}}, usando "eu" para se referir a {{user}}. Não descreva as ações do personagem do bot — apenas o que {{user}} faria ou diria.
```

#### 3ª Pessoa (ele/ela) — Estilo narrador
```
Descreva a próxima ação de {{user}} em terceira pessoa, como se estivesse narrando. Use "ele/ela" para se referir a {{user}}. Mantenha a perspectiva do usuário e não invada o espaço do personagem {{char}}. Foque no que {{user}} faz, sente ou pensa em relação a {{char}}.
```

### Variáveis Disponíveis

| Variável | Descrição |
|----------|-----------|
| `{{user}}` | Nome do usuário no chat |
| `{{char}}` | Nome do personagem |
| `{{last_user_message}}` | Última mensagem enviada pelo usuário |
| `{{message}}` | Alias para `{{last_user_message}}` |

## Funcionamento Técnico

1. Usuário clica direito na mensagem → submenu injetado pela extensão
2. Extensão armazena `profileId` + `mode` em `variables.local`
3. Dispara impersonate nativo (clicando no botão ou chamando `sendImpersonate`)
4. O `generate_interceptor` (`SmartImpersonateInterceptor`) captura a requisição
5. Injeta o prompt customizado como `system` message
6. Se `/profile-genstream` disponível, executa o slash command para usar outro profile
7. Sampling hints são injetados para guiar o modelo

## Roadmap

- [x] v0.1 — Context menu + profile picker + prompt injection
- [ ] v0.2 — Settings UI completa + prompt editor
- [ ] v0.3 — Template system + preview
- [ ] v0.4 — `/si-impersonate` slash commands
- [ ] v1.0 — Multi-profile + sampling overrides + keyboard shortcut + history
- [ ] v1.1 — A/B testing + rating + Smart-Memory integration
- [ ] v1.2 — Auto-impersonate + merge mode

## Troubleshooting

**O botão de personificar não aparece:**
- Verifique se a extensão está habilitada (Extensions → Smart Impersonate → checked)
- Verifique o console do browser (F12) para erros de carregamento

**A personificação usa o modelo do bot em vez do profile:**
- Verifique se o ST está em 1.18.0+
- Configure o campo "Connection Profile ST" no profile

**O prompt customizado não está sendo aplicado:**
- Verifique se o prompt do modo correto (1ª/2ª/3ª pessoa) está preenchido nas settings

## Licença

MIT

## Autor

[Megarazy](https://github.com/MegaRazy)
