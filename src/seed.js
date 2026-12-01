/**
 * DATOS INICIALES DEL PROTOTIPO — SUSHI KEIKO
 * Puedes editar menú, usuarios, mesas, ingredientes, precios e imágenes aquí.
 */

export const SEED = {
  users: [
    { id: 'u-owner', name: 'Propietario', username: 'dueno', password: 'demo123', role: 'owner', active: true },
    { id: 'u-admin', name: 'Administrador de prueba', username: 'admin', password: 'demo123', role: 'admin', active: true },
    { id: 'u-cashier', name: 'Cajero principal', username: 'cajero', password: 'demo123', role: 'cashier', active: true },
    { id: 'u-branch', name: 'Encargado de sucursal', username: 'sucursal', password: 'demo123', role: 'branch', active: true },
    { id: 'u-kitchen', name: 'Personal de cocina', username: 'cocina', password: 'demo123', role: 'kitchen', active: true }
  ],

  settings: {
    businessName: 'SUSHI KEIKO',
    whatsapp: '',
    // Solo se usa una tasa descargada. Ningún valor de demostración se declara como BCV.
    bsPerUsd: null,
    bcvRateMeta: null
  },

  tables: [
    { id: 'mesa-1', name: 'Mesa 01', active: true },
    { id: 'mesa-2', name: 'Mesa 02', active: true }
  ],

  ingredients: [
    { id: 'rice', name: 'Arroz para sushi', unit: 'g', stock: 10000, min: 1500, unitCostUsd: 0.0035 },
    { id: 'salmon', name: 'Salmón', unit: 'g', stock: 5000, min: 1000, unitCostUsd: 0.015 },
    { id: 'nori', name: 'Láminas de alga', unit: 'unidad', stock: 80, min: 10, unitCostUsd: 0.24 },
    { id: 'cream', name: 'Queso crema', unit: 'g', stock: 2500, min: 400, unitCostUsd: 0.006 },
    { id: 'crab', name: 'Kanikama', unit: 'g', stock: 3000, min: 500, unitCostUsd: 0.008 },
    { id: 'avocado', name: 'Aguacate', unit: 'g', stock: 2800, min: 400, unitCostUsd: 0.0055 },
    { id: 'soda', name: 'Refresco', unit: 'unidad', stock: 45, min: 8, unitCostUsd: 0.8 },
    { id: 'shrimp', name: 'Camarón', unit: 'g', stock: 2200, min: 300, unitCostUsd: 0.012 },
    { id: 'eel', name: 'Anguila', unit: 'g', stock: 1200, min: 200, unitCostUsd: 0.018 },
    { id: 'plantain', name: 'Plátano maduro', unit: 'g', stock: 2500, min: 350, unitCostUsd: 0.002 },
    { id: 'sesame', name: 'Ajonjolí', unit: 'g', stock: 700, min: 100, unitCostUsd: 0.004 },
    { id: 'tempura', name: 'Masa tempura', unit: 'g', stock: 1600, min: 250, unitCostUsd: 0.003 }
  ],

  products: [
    {
      id: 'p1',
      name: 'California Roll',
      description: 'Kanikama, aguacate, arroz y nori · 10 piezas',
      category: 'Rolls',
      price: 8.5,
      image: 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?w=800&q=80',
      available: true,
      special: false,
      recipe: [
        { ingredientId: 'rice', quantity: 180 },
        { ingredientId: 'crab', quantity: 80 },
        { ingredientId: 'avocado', quantity: 60 },
        { ingredientId: 'nori', quantity: 1 },
        { ingredientId: 'sesame', quantity: 8 }
      ]
    },
    {
      id: 'p2',
      name: 'Philadelphia Roll',
      description: 'Salmón, queso crema y arroz · 10 piezas',
      category: 'Rolls',
      price: 10,
      image: 'https://images.unsplash.com/photo-1617196034796-73dfa7b1fd56?w=800&q=80',
      available: true,
      special: true,
      recipe: [
        { ingredientId: 'rice', quantity: 180 },
        { ingredientId: 'salmon', quantity: 100 },
        { ingredientId: 'cream', quantity: 50 },
        { ingredientId: 'nori', quantity: 1 }
      ]
    },
    {
      id: 'p3',
      name: 'Tempura Roll',
      description: 'Roll crujiente con salmón y cobertura tempura · 10 piezas',
      category: 'Rolls',
      price: 12,
      image: 'https://images.unsplash.com/photo-1553621042-f6e147245754?w=800&q=80',
      available: true,
      special: false,
      recipe: [
        { ingredientId: 'rice', quantity: 180 },
        { ingredientId: 'salmon', quantity: 90 },
        { ingredientId: 'nori', quantity: 1 },
        { ingredientId: 'tempura', quantity: 60 }
      ]
    },
    {
      id: 'p4',
      name: 'Combo Keiko',
      description: 'California + Philadelphia + 2 refrescos',
      category: 'Combos',
      price: 20,
      image: 'https://images.unsplash.com/photo-1563612116625-3012372fccce?w=800&q=80',
      available: true,
      special: true,
      recipe: [
        { ingredientId: 'rice', quantity: 360 },
        { ingredientId: 'crab', quantity: 80 },
        { ingredientId: 'avocado', quantity: 60 },
        { ingredientId: 'salmon', quantity: 100 },
        { ingredientId: 'cream', quantity: 50 },
        { ingredientId: 'nori', quantity: 2 },
        { ingredientId: 'soda', quantity: 2 }
      ]
    },
    {
      id: 'p5',
      name: 'Refresco',
      description: 'Bebida fría · 350 ml',
      category: 'Bebidas',
      price: 2,
      image: 'https://images.unsplash.com/photo-1554866585-cd94860890b7?w=800&q=80',
      available: true,
      special: false,
      recipe: [{ ingredientId: 'soda', quantity: 1 }]
    },
    {
      id: 'p6',
      name: 'Dragon Roll',
      description: 'Camarón tempura, anguila y aguacate · 10 piezas',
      category: 'Rolls',
      price: 14,
      image: 'https://images.unsplash.com/photo-1611143669185-af224c5e3252?w=800&q=80',
      available: true,
      special: true,
      recipe: [
        { ingredientId: 'rice', quantity: 180 },
        { ingredientId: 'shrimp', quantity: 90 },
        { ingredientId: 'eel', quantity: 80 },
        { ingredientId: 'avocado', quantity: 60 },
        { ingredientId: 'nori', quantity: 1 }
      ]
    },
    {
      id: 'p7',
      name: 'Plátano Roll',
      description: 'Relleno de queso crema con topping de plátano maduro · 10 piezas',
      category: 'Rolls',
      price: 11,
      image: 'https://images.unsplash.com/photo-1582450871972-ab5ca7a72f8a?w=800&q=80',
      available: true,
      special: false,
      recipe: [
        { ingredientId: 'rice', quantity: 170 },
        { ingredientId: 'cream', quantity: 45 },
        { ingredientId: 'plantain', quantity: 80 },
        { ingredientId: 'nori', quantity: 1 }
      ]
    },
    {
      id: 'p8',
      name: 'Nigiri de Salmón',
      description: 'Salmón fresco sobre arroz · 6 piezas',
      category: 'Especiales',
      price: 9,
      image: 'https://images.unsplash.com/photo-1579584425555-c3ce17fd4351?w=800&q=80',
      available: true,
      special: false,
      recipe: [
        { ingredientId: 'rice', quantity: 120 },
        { ingredientId: 'salmon', quantity: 90 }
      ]
    },
    {
      id: 'p9',
      name: 'Limonada de coco',
      description: 'Bebida especial de la casa · 16 oz',
      category: 'Bebidas',
      price: 3.5,
      image: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?w=800&q=80',
      available: true,
      special: true,
      recipe: []
    }
  ],

  orders: [],
  sessions: [],
  stockMovements: []
};
