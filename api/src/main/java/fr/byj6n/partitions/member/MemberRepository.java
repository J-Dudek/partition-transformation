package fr.byj6n.partitions.member;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

interface MemberRepository extends JpaRepository<Member, UUID> {

    Optional<Member> findByEmail(String email);

    Optional<Member> findByEmailAndActiveTrue(String email);

    boolean existsByEmail(String email);

    List<Member> findAllByOrderByDisplayNameAsc();
}
