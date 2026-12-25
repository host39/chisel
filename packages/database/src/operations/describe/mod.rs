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

pub const SCHEMA_TABLES: &[TableDoc] = &[
    TableDoc {
        name: "projects",
        summary: "Private homes",
        omitted_columns: &[
            OmittedColumn {
                name: "name",
                reason: "Private home name",
            },
            OmittedColumn {
                name: "context",
                reason: "Private project notes",
            },
            OmittedColumn {
                name: "archived",
                reason: "Private home visibility",
            },
            OmittedColumn {
                name: "owner_id",
                reason: "Private account association",
            },
        ],
    },
    TableDoc {
        name: "photos",
        summary: "Private plans and references",
        omitted_columns: &[
            OmittedColumn {
                name: "content",
                reason: "Private images",
            },
            OmittedColumn {
                name: "project_id",
                reason: "Private project association",
            },
        ],
    },
    TableDoc {
        name: "design_options",
        summary: "Saved home designs",
        omitted_columns: &[
            OmittedColumn {
                name: "model",
                reason: "Private room geometry",
            },
            OmittedColumn {
                name: "summary",
                reason: "Private design notes",
            },
            OmittedColumn {
                name: "project_id",
                reason: "Private project association",
            },
            OmittedColumn {
                name: "parent_id",
                reason: "Private design association",
            },
        ],
    },
    TableDoc {
        name: "room_views",
        summary: "Saved photographic room previews",
        omitted_columns: &[
            OmittedColumn {
                name: "option_id",
                reason: "Private design association",
            },
            OmittedColumn {
                name: "content",
                reason: "Private generated image",
            },
            OmittedColumn {
                name: "provider",
                reason: "Private provider information",
            },
            OmittedColumn {
                name: "requested_model",
                reason: "Private model information",
            },
            OmittedColumn {
                name: "served_model",
                reason: "Private model information",
            },
        ],
    },
    TableDoc {
        name: "encrypted_records",
        summary: "Records only their owner can read",
        omitted_columns: &[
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
    },
    TableDoc {
        name: "encryption_endings",
        summary: "Accounts that are turning encryption off",
        omitted_columns: &[OmittedColumn {
            name: "owner_id",
            reason: "Private account association",
        }],
    },
];
