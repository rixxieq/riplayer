// gains in dB for 32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16k
export const EQ_PRESETS: { id: string; name: string; gains: number[] }[] = [
  { id: 'flat', name: 'Ровно', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass', name: 'Бас', gains: [7, 6, 4.5, 2, 0, 0, 0, 0, 0, 0] },
  { id: 'hiphop', name: 'Хип-хоп', gains: [5, 4.5, 2, 3, -1, -1, 1, -0.5, 1.5, 2.5] },
  { id: 'rock', name: 'Рок', gains: [4.5, 3.5, 2.5, 1, -0.5, -0.5, 1, 2.5, 3.5, 4] },
  { id: 'pop', name: 'Поп', gains: [-1, 1, 3, 4, 3, 0, -1, -1, -1, -1] },
  { id: 'electronic', name: 'Электроника', gains: [4.5, 4, 1, 0, -2, 2, 1, 1.5, 4, 5] },
  { id: 'vocal', name: 'Вокал', gains: [-2, -2, -1, 1, 3.5, 4, 3.5, 2, 0, -1] },
  { id: 'treble', name: 'Высокие', gains: [0, 0, 0, 0, 0, 1, 2.5, 4, 5.5, 6.5] },
  { id: 'loud', name: 'Громкость', gains: [6, 4, 0, 0, -1.5, 0, -1, -2, 4, 2] },
  { id: 'night', name: 'Ночной', gains: [-3, -2, 0, 1, 2, 2, 1.5, 0, -2, -3] },
  { id: 'phones', name: 'Наушники', gains: [3.5, 5.5, 3, -2, -1, 1, 3, 5.5, 7, 8] }
]
