/* Data files: the code is shared with the server, where an AI assistant uses them too. */
import { dataSource } from '@framity/shared/studio/data';

export * from '@framity/shared/studio/data';

/** A data source from a picked file. */
export const readDataFile = async (file) => dataSource(file.name, await file.text());
