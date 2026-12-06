// Connexion à la base partagée (Supabase, projet « recettes »). La clé « publishable » est publique par
// nature : sans le code secret d'une cuisine, elle ne donne accès à rien (tables fermées, fonctions protégées par code).
// Laisser vide pour le mode local (données dans le téléphone uniquement, pour les tests).
window.RECETTES_CONFIG = {
  supabaseUrl: 'https://mncsftyqtbrchizcxnbk.supabase.co',
  anonKey: 'sb_publishable_lUMW4TKwQq2ZMcl_nGrCLg_osoqbQo2'
};
