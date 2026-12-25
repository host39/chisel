//! Registry of application tables and what the reporting login may read from them.
//!
//! Register each table as domains are added so readonly grants stay in sync. `migrate` revokes
//! `SELECT` on every table, then grants it back only for tables listed here.

/// A column the reporting login must not read, with the reason (for example a secret or token).
#[derive(Clone, Copy, Debug)]
pub struct OmittedColumn {
    pub name: &'static str,
    pub reason: &'static str,
}

#[derive(Clone, Copy, Debug)]
pub struct TableDoc {
    pub name: &'static str,
    pub summary: &'static str,
    pub omitted_columns: &'static [OmittedColumn],
}

pub const SCHEMA_TABLES: &[TableDoc] = &[TableDoc {
    name: "encrypted_records",
    summary: "Sealed records and encrypted images",
    omitted_columns: &[
        OmittedColumn {
            name: "kid",
            reason: "Private key association",
        },
        OmittedColumn {
            name: "owner_id",
            reason: "Private account association",
        },
        OmittedColumn {
            name: "home_id",
            reason: "Private project association",
        },
        OmittedColumn {
            name: "sealed",
            reason: "Encrypted private content",
        },
        OmittedColumn {
            name: "file",
            reason: "Encrypted private image",
        },
    ],
}];
