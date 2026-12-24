'use client';

import { createContext, useContext } from 'react';

// Apart from the palette itself, so the account menu on public pages doesn't bring the palette and its windows along
export const PaletteContext = createContext({ open: () => {}, available: false });
export const useCommandPalette = () => useContext(PaletteContext);
