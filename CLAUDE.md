@AGENTS.md
# MusicLab Instrument - Frontend

Spec completo em `spec/spec-frontend.md` — leia antes de qualquer implementação.

## Regras do projeto
- Next.js 15 (App Router), React 19, TypeScript, Tailwind
- Estado de servidor: TanStack Query. Estado de sessão/áudio: Zustand
- Tipos em `lib/types.ts` devem espelhar exatamente os DTOs do backend (nomes de campo idênticos)
- Detecção de pitch roda 100% no client via AudioWorklet — nunca enviar áudio bruto ao backend
- Nunca usar ScriptProcessorNode (deprecated) nem setInterval para sincronizar a cifra
- Backend roda em http://localhost:8080, WS em ws://localhost:8080
C:\Users\ricar\Documents\desenvolvimento\music-lab> claude --dangerously-skip-permissions