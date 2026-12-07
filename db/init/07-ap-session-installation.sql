-- Additive migration. Existing access sessions remain usable by Login.
IF COL_LENGTH('dbo.log_session', 'ap_installation_id') IS NULL
    ALTER TABLE dbo.log_session ADD ap_installation_id uniqueidentifier NULL;
GO
