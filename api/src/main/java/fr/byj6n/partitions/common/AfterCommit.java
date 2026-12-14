package fr.byj6n.partitions.common;

import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Ce qui ne doit se faire qu'une fois la transaction validée : effacer des fichiers, envoyer un e-mail. */
public final class AfterCommit {

    private AfterCommit() {}

    /** Exécute {@code action} après la validation de la transaction en cours, jamais si elle est annulée. */
    public static void run(Runnable action) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                action.run();
            }
        });
    }
}
