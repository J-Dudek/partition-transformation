package fr.byj6n.partitions.instrument;

/** Instrument du catalogue partagé avec le worker ({@code contracts/instruments.json}). */
public record Instrument(String key, String name, String tonality, boolean transposable) {}
