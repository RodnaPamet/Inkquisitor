/**
 * The usefulness corpus's books, as the review page names them (Phase 5.H-b). Client-safe: the page reads this and
 * the committed sample, never the corpus files (which only the tests and the sampling script read). The unit test
 * holds it equal to the manifest (`tests/fixtures/prose-corpus/corpus.json`).
 */
export interface CorpusBookInfo {
    id: string;
    title: string;
    author: string;
    published: number;
    genre: string;
    /** The person its style sheet names (the rubric reads it). */
    person: string;
}

export const CORPUS_BOOKS: readonly CorpusBookInfo[] = [
    { id: 'hound', title: 'The Hound of the Baskervilles', author: 'Arthur Conan Doyle', published: 1902, genre: 'mystery', person: 'first' },
    { id: 'pride', title: 'Pride and Prejudice', author: 'Jane Austen', published: 1813, genre: 'romance', person: 'third_omniscient' },
    { id: 'time-machine', title: 'The Time Machine', author: 'H. G. Wells', published: 1895, genre: 'science fiction', person: 'first' },
    { id: 'dracula', title: 'Dracula', author: 'Bram Stoker', published: 1897, genre: 'horror', person: 'first' },
    { id: 'treasure', title: 'Treasure Island', author: 'Robert Louis Stevenson', published: 1883, genre: 'adventure', person: 'first' },
    { id: 'riders', title: 'Riders of the Purple Sage', author: 'Zane Grey', published: 1912, genre: 'western', person: 'third_limited' },
    { id: 'call-wild', title: 'The Call of the Wild', author: 'Jack London', published: 1903, genre: 'animal adventure', person: 'third_limited' },
    { id: 'alice', title: "Alice's Adventures in Wonderland", author: 'Lewis Carroll', published: 1865, genre: "children's fantasy", person: 'third_limited' },
];

export function corpusBookInfo(id: string): CorpusBookInfo | null {
    return CORPUS_BOOKS.find((b) => b.id === id) ?? null;
}
