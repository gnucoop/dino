describe('dino-edit-report-schema', () => {
  beforeEach(() => {
    cy.visit('/reports');
    // Pick the edit action by its icon: the first button of a card is the share link when the
    // schema has one.
    cy.get('.dino-collect-card-bar mat-icon')
      .filter((_, el) => el.textContent!.trim() === 'edit')
      .first()
      .click({force: true});
    cy.get('dino-edit-report-schema').should('exist');
  });

  it('should show a rendered Ajf Report Instance', () => {
    cy.get('ajf-report').should('exist');
  });

  it('should show a form with all Report Schema basic attributes inputs', () => {
    cy.get('.dino-report-attributes').should('be.visible');
  });

  it('should open a dialog for Importing a Report Schema from an xlsx file', () => {
    cy.get('.dino-edit-report-schema-actions button').first().click();
    // The dialog component host is `display: contents`, which Cypress never counts as visible:
    // check the dialog container instead.
    cy.get('mat-dialog-container dino-import-report-schema').should('exist');
    cy.get('mat-dialog-container').should('be.visible');
  });
});
