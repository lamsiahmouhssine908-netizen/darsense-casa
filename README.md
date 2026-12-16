# DarSense — Scanner Qualité de Vie & Santé Immobilière (Casablanca)

Laboratoire virtuel PWA + IA pour diagnostiquer un appartement en 60 secondes (soleil & vent, acoustique & écho RT60, humidité/moisissure des murs par Vision IA, débit 4G/5G indoor, commodités de proximité) et calculer sa compatibilité santé selon les seuils OMS (WHO Housing & Health Guidelines), dans le respect de la Loi 09-08.

## Démarrage rapide

```bash
npm install
cp .env.example .env.local
# Ajoutez GEMINI_API_KEY (et optionnellement vos clés Supabase) dans .env.local
npm run dev
```

Ouvrez `http://localhost:3000`.

> **Note importante pour mobile (Micro + Boussole + GPS) :** Les navigateurs iOS Safari et Android Chrome exigent **HTTPS** pour les capteurs. Déployez directement sur Vercel (`npx vercel --prod`) et ajoutez vos variables d'environnement dans le dashboard Vercel.

## Configuration Supabase (Optionnelle — Realtime & Partage QR)

1. Créez un projet gratuit sur [supabase.com](https://supabase.com).
2. Exécutez le fichier `supabase/schema.sql` dans **SQL Editor**.
3. Ajoutez `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY` dans `.env.local` et Vercel.

Sans Supabase ni Gemini, l'application reste 100% fonctionnelle en mode autonome (moteur OMS déterministe + stockage local).
