# Architecture Decision Records

This directory captures significant technical decisions for Chisel. Each ADR records **why** a choice was made, not how it is implemented today.

ADRs 001 to 005 describe the shared foundation. Chisel's own decisions start at 006.

To add a new ADR:

1. Copy `000-template.md` to a new file with the next number in sequence.
2. Fill in the sections and set the status.
3. Update the status of any ADRs this one supersedes.

## Index

- [001 - Domain-Driven Design and Clean Architecture](./001-domain-driven-design.md)
- [002 - Database Migrations and Local Seed](./002-database-migrations-and-seed.md)
- [003 - Rust Backend Stack](./003-rust-backend-stack.md)
- [004 - Contracts and Type Sharing](./004-contracts-and-type-sharing.md)
- [005 - Authentication With rsauth](./005-authentication-with-rsauth.md)
- [006 - Home Model and Floor Plan Intake](./006-home-model-and-floor-plan-intake.md)
- [007 - Rendering and Room Consistency](./007-rendering-and-room-consistency.md)
- [008 - Reference Image Placement](./008-reference-image-placement.md)
- [009 - AI Edit Loop, Options, and Model Providers](./009-ai-edit-loop-and-providers.md)
- [010 - Walkthrough and Immersive Navigation](./010-walkthrough-and-immersive-navigation.md)
- [011 - Android Client](./011-android-client.md)
- [012 - End-to-End Encryption](./012-end-to-end-encryption.md)

## Research Status

ADRs 006 to 010 record the design work in #3, #10 and #12. The [walkthrough experiment](../research/walkthrough/README.md) runs separately from the web and Android clients. The [controlled experiment](./007-rendering-and-room-consistency.md#validation-spike) records initial measurements and the evidence still needed for a real home.
