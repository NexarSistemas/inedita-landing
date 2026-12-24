const demoPromotions = [
  {
    title: 'Beneficios en la colección',
    description: 'Ejemplo de cómo se mostrará una promoción. Sin descuento ni vigencia anunciados.',
    isDemo: true,
  },
];

// La vista consume este método asincrónico. Una fuente remota puede devolver
// los mismos campos para las promociones disponibles.
export async function listPromotions() {
  return demoPromotions.map((promotion) => ({ ...promotion }));
}
